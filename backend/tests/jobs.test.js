import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { pool } from '../src/db/databasePool.js'
import { runInTransaction } from '../src/db/runInTransaction.js'
import { environmentConfig } from '../src/config/environmentConfig.js'
import { cancelQueuedJobs, enqueueJob, supersedeQueuedJobs } from '../src/jobs/jobQueue.js'
import { computeRetryDelayMilliseconds, createJobWorker } from '../src/jobs/jobWorker.js'
import { claimNextJob, completeJob, reapExpiredJobs } from '../src/repositories/jobsRepository.js'
import { ConflictError, NotFoundError, PermanentJobError } from '../src/shared/errors.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase } from './helpers/databaseTestHelper.js'

const TEST_QUEUE_NAME = 'test_queue'
const SILENT_LOGGER = { log() {}, warn() {}, error() {} }
const CHILD_WORKER_PATH = fileURLToPath(new URL('./helpers/jobWorkerChildProcess.js', import.meta.url))

let runningWorkers = []

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
})

afterEach(async () => {
  await Promise.all(runningWorkers.map((worker) => worker.stop({ graceMilliseconds: 0 })))
  runningWorkers = []
})

afterAll(async () => {
  await closeTestDatabase()
})

async function createBusiness(slug) {
  const result = await pool.query(
    `INSERT INTO businesses (name, slug, widget_key) VALUES ($1, $1, $2) RETURNING id`,
    [slug, `wk_${slug}`],
  )
  return result.rows[0].id
}

async function findJob(jobId) {
  const result = await pool.query('SELECT * FROM jobs WHERE id = $1', [jobId])
  return result.rows[0]
}

async function countJobs() {
  const result = await pool.query('SELECT count(*)::int AS count FROM jobs')
  return result.rows[0].count
}

async function enqueueCommitted(options) {
  return runInTransaction((client) => enqueueJob(client, { queueName: TEST_QUEUE_NAME, ...options }))
}

async function startWorker(handlers, options = {}) {
  const worker = createJobWorker({
    pool,
    connectionString: environmentConfig.databaseUrl,
    handlers,
    pollIntervalMilliseconds: 50,
    reapIntervalMilliseconds: 50,
    logger: SILENT_LOGGER,
    ...options,
  })
  runningWorkers.push(worker)
  await worker.start()
  return worker
}

async function waitFor(predicate, timeoutMilliseconds = 5_000) {
  const deadline = Date.now() + timeoutMilliseconds
  while (Date.now() < deadline) {
    if (await predicate()) {
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('Condition not met in time.')
}

async function waitForJobStatus(jobId, status, timeoutMilliseconds) {
  await waitFor(async () => (await findJob(jobId))?.status === status, timeoutMilliseconds)
  return findJob(jobId)
}

describe('enqueueJob (transactional outbox)', () => {
  it('commits the job with the transaction that adds it', async () => {
    const businessId = await createBusiness('outbox-commit')
    const { job, isDuplicate } = await enqueueCommitted({ businessId, payload: { conversationId: 'abc' } })

    expect(isDuplicate).toBe(false)
    expect(job).toMatchObject({
      queueName: TEST_QUEUE_NAME,
      businessId,
      payload: { conversationId: 'abc' },
      status: 'queued',
      attemptCount: 0,
      maximumAttemptCount: 5,
    })
    expect((await findJob(job.id)).status).toBe('queued')
  })

  it('rolls back the job together with the triggering write', async () => {
    const triggerFailure = new Error('the triggering write failed after the enqueue')

    await expect(
      runInTransaction(async (client) => {
        const businessResult = await client.query(
          `INSERT INTO businesses (name, slug, widget_key) VALUES ('Gone', 'gone', 'wk_gone') RETURNING id`,
        )
        await enqueueJob(client, { queueName: TEST_QUEUE_NAME, businessId: businessResult.rows[0].id })
        throw triggerFailure
      }),
    ).rejects.toBe(triggerFailure)

    expect(await countJobs()).toBe(0)
    const businessResult = await pool.query(`SELECT count(*)::int AS count FROM businesses WHERE slug = 'gone'`)
    expect(businessResult.rows[0].count).toBe(0)
  })

  it('wakes no worker for a rolled-back job', async () => {
    let handledCount = 0
    await startWorker({ [TEST_QUEUE_NAME]: { handle: async () => { handledCount += 1 } } })

    await expect(
      runInTransaction(async (client) => {
        await enqueueJob(client, { queueName: TEST_QUEUE_NAME })
        throw new Error('rolled back')
      }),
    ).rejects.toThrow('rolled back')

    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(handledCount).toBe(0)
  })

  it('refuses a queue name that is not lowercase snake_case', async () => {
    await expect(enqueueCommitted({ queueName: 'Bad-Name' })).rejects.toThrow('Invalid job queue name')
  })
})

describe('dedupe keys', () => {
  it('does not duplicate a job whose dedupe key is still active', async () => {
    const businessId = await createBusiness('dedupe')
    const first = await enqueueCommitted({ businessId, dedupeKey: 'conversation-1' })
    const second = await enqueueCommitted({ businessId, dedupeKey: 'conversation-1', payload: { other: true } })

    expect(second.isDuplicate).toBe(true)
    expect(second.job.id).toBe(first.job.id)
    expect(await countJobs()).toBe(1)
  })

  it('also dedupes platform jobs, which have no business', async () => {
    await enqueueCommitted({ dedupeKey: 'hourly-cleanup' })
    const second = await enqueueCommitted({ dedupeKey: 'hourly-cleanup' })

    expect(second.isDuplicate).toBe(true)
    expect(await countJobs()).toBe(1)
  })

  it('keeps dedupe keys of different businesses apart', async () => {
    const alphaBusinessId = await createBusiness('dedupe-alpha')
    const betaBusinessId = await createBusiness('dedupe-beta')
    await enqueueCommitted({ businessId: alphaBusinessId, dedupeKey: 'same-key' })
    const betaResult = await enqueueCommitted({ businessId: betaBusinessId, dedupeKey: 'same-key' })

    expect(betaResult.isDuplicate).toBe(false)
    expect(await countJobs()).toBe(2)
  })

  it('accepts the key again once the earlier job has finished', async () => {
    const first = await enqueueCommitted({ dedupeKey: 'reusable' })
    await pool.query(`UPDATE jobs SET status = 'succeeded', finished_at = now() WHERE id = $1`, [first.job.id])

    const second = await enqueueCommitted({ dedupeKey: 'reusable' })
    expect(second.isDuplicate).toBe(false)
    expect(second.job.id).not.toBe(first.job.id)
  })

  it('makes a concurrent enqueue wait for the first transaction and then return its job', async () => {
    const firstClient = await pool.connect()
    try {
      await firstClient.query('BEGIN')
      const first = await enqueueJob(firstClient, { queueName: TEST_QUEUE_NAME, dedupeKey: 'race' })

      const secondPromise = enqueueCommitted({ dedupeKey: 'race' })
      await new Promise((resolve) => setTimeout(resolve, 100))
      await firstClient.query('COMMIT')

      const second = await secondPromise
      expect(second.isDuplicate).toBe(true)
      expect(second.job.id).toBe(first.job.id)
      expect(await countJobs()).toBe(1)
    } finally {
      firstClient.release()
    }
  })
})

describe('cancel and supersede', () => {
  it('cancels only the queued jobs that match, in the caller transaction', async () => {
    const businessId = await createBusiness('cancel')
    const otherBusinessId = await createBusiness('cancel-other')
    const target = await enqueueCommitted({ businessId, payload: { conversationId: 'c1', messageId: 'm1' } })
    const otherConversation = await enqueueCommitted({ businessId, payload: { conversationId: 'c2' } })
    const otherBusiness = await enqueueCommitted({ businessId: otherBusinessId, payload: { conversationId: 'c1' } })

    const cancelledCount = await runInTransaction((client) =>
      cancelQueuedJobs(client, {
        businessId,
        queueNames: [TEST_QUEUE_NAME],
        payloadContains: { conversationId: 'c1' },
      }),
    )

    expect(cancelledCount).toBe(1)
    expect((await findJob(target.job.id)).status).toBe('cancelled')
    expect((await findJob(target.job.id)).finished_at).not.toBeNull()
    expect((await findJob(otherConversation.job.id)).status).toBe('queued')
    expect((await findJob(otherBusiness.job.id)).status).toBe('queued')
  })

  it('leaves a running job to its handler', async () => {
    const businessId = await createBusiness('cancel-running')
    const { job } = await enqueueCommitted({ businessId })
    await claimNextJob(pool, {
      queueName: TEST_QUEUE_NAME,
      workerId: 'test',
      leaseMilliseconds: 60_000,
      perBusinessConcurrency: 1,
    })

    const cancelledCount = await cancelQueuedJobs(pool, { businessId, queueNames: [TEST_QUEUE_NAME] })
    expect(cancelledCount).toBe(0)
    expect((await findJob(job.id)).status).toBe('running')
  })

  it('supersedes the queued job of a dedupe key and frees the key', async () => {
    const businessId = await createBusiness('supersede')
    const older = await enqueueCommitted({ businessId, dedupeKey: 'draft-1' })

    const newer = await runInTransaction(async (client) => {
      await supersedeQueuedJobs(client, { businessId, queueNames: [TEST_QUEUE_NAME], dedupeKey: 'draft-1' })
      return enqueueJob(client, { queueName: TEST_QUEUE_NAME, businessId, dedupeKey: 'draft-1' })
    })

    expect((await findJob(older.job.id)).status).toBe('superseded')
    expect(newer.isDuplicate).toBe(false)
    expect((await findJob(newer.job.id)).status).toBe('queued')
  })

  it('does not run cancelled jobs', async () => {
    const { job } = await enqueueCommitted({})
    await cancelQueuedJobs(pool, { businessId: null, queueNames: [TEST_QUEUE_NAME] })
    let handledCount = 0
    await startWorker({ [TEST_QUEUE_NAME]: { handle: async () => { handledCount += 1 } } })

    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(handledCount).toBe(0)
    expect((await findJob(job.id)).status).toBe('cancelled')
  })
})

describe('job worker', () => {
  it('runs a job and marks it succeeded', async () => {
    const handledJobs = []
    await startWorker({ [TEST_QUEUE_NAME]: { handle: async (job) => { handledJobs.push(job) } } })
    const { job } = await enqueueCommitted({ payload: { hello: 'world' } })

    const finishedRow = await waitForJobStatus(job.id, 'succeeded')
    expect(finishedRow).toMatchObject({ attempt_count: 1, locked_by: null, lease_token: null })
    expect(finishedRow.finished_at).not.toBeNull()
    expect(handledJobs).toHaveLength(1)
    expect(handledJobs[0]).toMatchObject({ id: job.id, payload: { hello: 'world' }, attemptCount: 1 })
  })

  it('is woken by NOTIFY without waiting for the next poll', async () => {
    await startWorker({ [TEST_QUEUE_NAME]: { handle: async () => {} } }, { pollIntervalMilliseconds: 60_000 })
    const { job } = await enqueueCommitted({})

    await waitForJobStatus(job.id, 'succeeded', 2_000)
  })

  it('does not run a job before its run_at', async () => {
    let handledAt = null
    await startWorker({ [TEST_QUEUE_NAME]: { handle: async () => { handledAt = Date.now() } } })
    const enqueuedAt = Date.now()
    const { job } = await enqueueCommitted({ runAt: new Date(enqueuedAt + 400) })

    await waitForJobStatus(job.id, 'succeeded')
    expect(handledAt - enqueuedAt).toBeGreaterThanOrEqual(350)
  })

  it('retries a failed attempt after a backoff', async () => {
    let attemptCount = 0
    await startWorker({
      [TEST_QUEUE_NAME]: {
        retryBaseDelayMilliseconds: 10,
        handle: async () => {
          attemptCount += 1
          if (attemptCount === 1) {
            throw new Error('provider returned 429')
          }
        },
      },
    })
    const { job } = await enqueueCommitted({})

    const finishedRow = await waitForJobStatus(job.id, 'succeeded')
    expect(finishedRow.attempt_count).toBe(2)
    expect(finishedRow.last_error).toBe('provider returned 429')
  })

  it('fails a poison job after its last attempt and keeps it for inspection', async () => {
    let attemptCount = 0
    await startWorker({
      [TEST_QUEUE_NAME]: {
        retryBaseDelayMilliseconds: 10,
        handle: async () => {
          attemptCount += 1
          throw new Error(`broken payload, attempt ${attemptCount}`)
        },
      },
    })
    const { job } = await enqueueCommitted({ maximumAttemptCount: 3 })

    const failedRow = await waitForJobStatus(job.id, 'failed')
    expect(attemptCount).toBe(3)
    expect(failedRow).toMatchObject({ attempt_count: 3, last_error: 'broken payload, attempt 3' })
    expect(failedRow.finished_at).not.toBeNull()
  })

  it('fails at once on a PermanentJobError', async () => {
    let attemptCount = 0
    await startWorker({
      [TEST_QUEUE_NAME]: {
        handle: async () => {
          attemptCount += 1
          throw new PermanentJobError('conversation no longer exists')
        },
      },
    })
    const { job } = await enqueueCommitted({})

    const failedRow = await waitForJobStatus(job.id, 'failed')
    expect(attemptCount).toBe(1)
    expect(failedRow.last_error).toBe('conversation no longer exists')
  })

  it.each([
    ['fails at once and runs the failure hook', new NotFoundError('Conversation not found.'), 'failed', 1],
    ['completes without a failure', new ConflictError('This conversation is resolved.'), 'succeeded', 0],
  ])('%s on a domain error (#182)', async (_title, error, expectedStatus, expectedHookCalls) => {
    let attemptCount = 0
    let hookCalls = 0
    await startWorker({
      [TEST_QUEUE_NAME]: {
        handle: async () => {
          attemptCount += 1
          throw error
        },
        onPermanentFailure: () => { hookCalls += 1 },
      },
    })
    const { job } = await enqueueCommitted({ maximumAttemptCount: 3 })

    await waitForJobStatus(job.id, expectedStatus)
    await waitFor(() => hookCalls === expectedHookCalls)
    expect({ attemptCount, hookCalls }).toEqual({ attemptCount: 1, hookCalls: expectedHookCalls })
  })

  it('times out a hanging attempt and aborts its signal', async () => {
    let receivedSignal = null
    await startWorker({
      [TEST_QUEUE_NAME]: {
        timeoutMilliseconds: 100,
        handle: (_job, { signal }) => {
          receivedSignal = signal
          return new Promise(() => {})
        },
      },
    })
    const { job } = await enqueueCommitted({ maximumAttemptCount: 1 })

    const failedRow = await waitForJobStatus(job.id, 'failed')
    expect(failedRow.last_error).toMatch(/did not finish within 100 ms/)
    expect(receivedSignal.aborted).toBe(true)
  })

  it('runs the permanent-failure hook once, after the last attempt fails', async () => {
    const failedJobs = []
    await startWorker({
      [TEST_QUEUE_NAME]: {
        retryBaseDelayMilliseconds: 1,
        retryMaximumDelayMilliseconds: 1,
        handle: async () => { throw new Error('still broken') },
        onPermanentFailure: async (job) => { failedJobs.push(job) },
      },
    })
    const { job } = await enqueueCommitted({ maximumAttemptCount: 2, payload: { conversationId: 'c-1' } })

    await waitForJobStatus(job.id, 'failed')
    await waitFor(async () => failedJobs.length === 1)
    expect(failedJobs[0]).toMatchObject({ id: job.id, status: 'failed', attemptCount: 2, payload: { conversationId: 'c-1' } })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(failedJobs).toHaveLength(1)
  })

  it('runs the permanent-failure hook for a timed-out last attempt, and a hook error does not stop the worker', async () => {
    const failedJobIds = []
    await startWorker({
      [TEST_QUEUE_NAME]: {
        timeoutMilliseconds: 50,
        handle: (job) => (job.payload.hangs ? new Promise(() => {}) : Promise.resolve()),
        onPermanentFailure: async (job) => {
          failedJobIds.push(job.id)
          throw new Error('hook broke')
        },
      },
    })
    const { job: hangingJob } = await enqueueCommitted({ maximumAttemptCount: 1, payload: { hangs: true } })
    await waitFor(async () => failedJobIds.includes(hangingJob.id))

    const { job: nextJob } = await enqueueCommitted({ payload: { hangs: false } })
    await waitForJobStatus(nextJob.id, 'succeeded')
  })

  it('runs each queue\'s sweep on its interval', async () => {
    let sweepCount = 0
    await startWorker({
      [TEST_QUEUE_NAME]: {
        handle: async () => {},
        sweepIntervalMilliseconds: 20,
        sweep: async () => {
          sweepCount += 1
          if (sweepCount === 1) throw new Error('first sweep broke')
        },
      },
    })
    await waitFor(async () => sweepCount >= 3)
  })

  it('caps the running jobs of one business so others are not starved', async () => {
    const busyBusinessId = await createBusiness('busy-tenant')
    const quietBusinessId = await createBusiness('quiet-tenant')
    const runningByBusiness = new Map()
    let highestBusyCount = 0
    let quietStartedWhileBusyRan = false

    await startWorker({
      [TEST_QUEUE_NAME]: {
        concurrency: 4,
        perBusinessConcurrency: 1,
        handle: async (job) => {
          const runningCount = (runningByBusiness.get(job.businessId) ?? 0) + 1
          runningByBusiness.set(job.businessId, runningCount)
          if (job.businessId === busyBusinessId) {
            highestBusyCount = Math.max(highestBusyCount, runningCount)
          } else if ((runningByBusiness.get(busyBusinessId) ?? 0) > 0) {
            quietStartedWhileBusyRan = true
          }
          await new Promise((resolve) => setTimeout(resolve, 150))
          runningByBusiness.set(job.businessId, runningByBusiness.get(job.businessId) - 1)
        },
      },
    })

    const busyJobs = []
    await runInTransaction(async (client) => {
      for (let index = 0; index < 3; index += 1) {
        busyJobs.push(await enqueueJob(client, { queueName: TEST_QUEUE_NAME, businessId: busyBusinessId }))
      }
    })
    const quietJob = await enqueueCommitted({ businessId: quietBusinessId })

    await waitForJobStatus(quietJob.job.id, 'succeeded')
    for (const { job } of busyJobs) {
      await waitForJobStatus(job.id, 'succeeded')
    }
    expect(highestBusyCount).toBe(1)
    expect(quietStartedWhileBusyRan).toBe(true)
  })

  it('only claims jobs of its own queues', async () => {
    await startWorker({ [TEST_QUEUE_NAME]: { handle: async () => {} } })
    const { job } = await enqueueCommitted({ queueName: 'other_queue' })

    await new Promise((resolve) => setTimeout(resolve, 200))
    expect((await findJob(job.id)).status).toBe('queued')
  })

  it('gives back a running job on stop without counting the attempt', async () => {
    let releaseHandler
    const worker = await startWorker({
      [TEST_QUEUE_NAME]: { handle: () => new Promise((resolve) => { releaseHandler = resolve }) },
    })
    const { job } = await enqueueCommitted({})
    await waitForJobStatus(job.id, 'running')

    await worker.stop({ graceMilliseconds: 50 })
    const releasedRow = await findJob(job.id)
    expect(releasedRow).toMatchObject({ status: 'queued', attempt_count: 0, lease_token: null })

    // The handler finishing late must not mark the job succeeded: its lease is gone.
    releaseHandler()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect((await findJob(job.id)).status).toBe('queued')
  })
})

describe('worker loss (visibility timeout)', () => {
  it('re-claims the job of a killed worker after its lease ends, and completes it once', async () => {
    const { job } = await enqueueCommitted({})
    // stdin stays a pipe: the child exits by itself if this test process dies before killing it.
    const childProcess = spawn(process.execPath, [CHILD_WORKER_PATH, TEST_QUEUE_NAME, '800'], {
      stdio: ['pipe', 'pipe', 'inherit'],
    })
    const childExited = new Promise((resolve) => childProcess.on('exit', resolve))
    try {
      await new Promise((resolve, reject) => {
        childProcess.stdout.on('data', (chunk) => {
          if (chunk.toString().includes(`started ${job.id}`)) {
            resolve()
          }
        })
        childExited.then(() => reject(new Error('The child worker exited before it started the job.')))
      })
      expect(await findJob(job.id)).toMatchObject({ status: 'running', locked_by: 'doomed-child-worker' })
    } finally {
      childProcess.kill('SIGKILL')
      await childExited
    }

    let handledCount = 0
    await startWorker({ [TEST_QUEUE_NAME]: { handle: async () => { handledCount += 1 } } })

    const finishedRow = await waitForJobStatus(job.id, 'succeeded', 5_000)
    expect(handledCount).toBe(1)
    expect(finishedRow.attempt_count).toBe(2)
    expect(finishedRow.last_error).toMatch(/lease expired/)

    // Nothing runs it a third time.
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(handledCount).toBe(1)
  }, 15_000)

  it('ignores the result of a worker whose lease was taken over', async () => {
    const { job } = await enqueueCommitted({})
    const claimOptions = { queueName: TEST_QUEUE_NAME, workerId: 'slow', leaseMilliseconds: 1, perBusinessConcurrency: 1 }
    const slowClaim = await claimNextJob(pool, claimOptions)
    await new Promise((resolve) => setTimeout(resolve, 20))

    const reapedRows = await reapExpiredJobs(pool)
    expect(reapedRows).toHaveLength(1)
    expect(reapedRows[0]).toMatchObject({ id: job.id, queue_name: TEST_QUEUE_NAME, status: 'queued' })
    const freshClaim = await claimNextJob(pool, { ...claimOptions, workerId: 'fresh', leaseMilliseconds: 60_000 })

    expect(await completeJob(pool, { jobId: job.id, leaseToken: slowClaim.lease_token })).toBe(false)
    expect((await findJob(job.id)).status).toBe('running')
    expect(await completeJob(pool, { jobId: job.id, leaseToken: freshClaim.lease_token })).toBe(true)
    expect((await findJob(job.id)).status).toBe('succeeded')
  })

  it('fails a job whose last attempt lost its worker', async () => {
    const { job } = await enqueueCommitted({ maximumAttemptCount: 1 })
    await claimNextJob(pool, { queueName: TEST_QUEUE_NAME, workerId: 'dead', leaseMilliseconds: 1, perBusinessConcurrency: 1 })
    await new Promise((resolve) => setTimeout(resolve, 20))

    await reapExpiredJobs(pool)
    expect(await findJob(job.id)).toMatchObject({ status: 'failed', attempt_count: 1 })
  })

  it('runs the permanent-failure hook of a job the reaper fails', async () => {
    const { job } = await enqueueCommitted({ maximumAttemptCount: 1 })
    await claimNextJob(pool, { queueName: TEST_QUEUE_NAME, workerId: 'dead', leaseMilliseconds: 1, perBusinessConcurrency: 1 })
    await new Promise((resolve) => setTimeout(resolve, 20))

    const failedJobs = []
    await startWorker({
      [TEST_QUEUE_NAME]: { handle: async () => {}, onPermanentFailure: async (failedJob) => { failedJobs.push(failedJob) } },
    })
    await waitFor(async () => failedJobs.length === 1)
    expect(failedJobs[0]).toMatchObject({ id: job.id, status: 'failed', queueName: TEST_QUEUE_NAME })
  })
})

describe('computeRetryDelayMilliseconds', () => {
  const retryPolicy = { retryBaseDelayMilliseconds: 1_000, retryMaximumDelayMilliseconds: 10_000 }

  it('doubles the delay each attempt, with jitter between half and all of it', () => {
    expect(computeRetryDelayMilliseconds(1, retryPolicy, 0)).toBe(500)
    expect(computeRetryDelayMilliseconds(1, retryPolicy, 1)).toBe(1_000)
    expect(computeRetryDelayMilliseconds(3, retryPolicy, 0)).toBe(2_000)
    expect(computeRetryDelayMilliseconds(3, retryPolicy, 1)).toBe(4_000)
  })

  it('never goes above the maximum delay', () => {
    expect(computeRetryDelayMilliseconds(20, retryPolicy, 1)).toBe(10_000)
  })
})
