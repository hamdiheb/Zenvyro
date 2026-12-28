import { hostname } from 'node:os'
import { randomUUID } from 'node:crypto'
import { Client } from 'pg'
import {
  claimNextJob,
  completeJob,
  failJob,
  reapExpiredJobs,
  releaseJob,
} from '../repositories/jobsRepository.js'
import { JOBS_QUEUED_CHANNEL, toJob } from './jobQueue.js'
import { logger as applicationLogger } from '../observability/logger.js'
import { recordJobAttempt } from '../observability/metrics.js'
import { ConflictError, NotFoundError, PermanentJobError } from '../shared/errors.js'
import { runForBusiness } from '../db/tenantContext.js'

// Runs jobs from the jobs table. One worker can serve several queues; each queue has its own handler and
// its own limits, so a slow queue cannot take the slots of another (bulkhead).
//
// A queue definition (handlers[queueName]):
//   handle(job, { signal })        does the work. Throw to fail the attempt. Throw a PermanentJobError when
//                                  a retry cannot help. A NotFoundError counts as one, and a ConflictError
//                                  completes the job: someone else did or undid the work (#182). signal aborts when the attempt times out.
//                                  A job can run more than once (a worker can die after the work but before
//                                  recording it), so the work must be idempotent, for example through a
//                                  unique key on what it writes.
//   concurrency                    jobs of this queue that run at once in this worker. Default 5.
//   perBusinessConcurrency         jobs of one business that run at once in this queue, across all workers.
//                                  Default 2.
//   timeoutMilliseconds            how long one attempt may take. The lease is this plus LEASE_GRACE_MILLISECONDS,
//                                  so the worker records its own timeout before any other worker may take the
//                                  job back (#176). Default 60 s.
//   retryBaseDelayMilliseconds     delay before the first retry; it doubles each attempt. Default 1 s.
//   retryMaximumDelayMilliseconds  upper bound of that delay. Default 5 min.
//   onPermanentFailure(job)        optional. Runs once a job has failed for good: its last attempt failed or
//                                  timed out, or its worker died on the last attempt. For work that must not
//                                  end in silence, such as handing an unanswered customer to a person (#176).
//                                  Must be idempotent. Its errors are logged, never thrown.
//   sweep()                        optional. Runs every sweepIntervalMilliseconds (default 60 s) to repair
//                                  what jobs alone cannot, such as work whose job was never enqueued.
//                                  Its errors are logged, never thrown.
//
// How work is found: a NOTIFY from enqueueJob wakes the queue at once, a poll every pollIntervalMilliseconds
// catches delayed jobs and missed notifications, and a reaper every reapIntervalMilliseconds puts back jobs
// whose worker died.

const DEFAULT_QUEUE_DEFINITION = Object.freeze({
  concurrency: 5,
  perBusinessConcurrency: 2,
  timeoutMilliseconds: 60_000,
  retryBaseDelayMilliseconds: 1_000,
  retryMaximumDelayMilliseconds: 5 * 60_000,
})
// Time between an attempt's own timeout and the end of its lease, so the timeout is always recorded first.
export const LEASE_GRACE_MILLISECONDS = 5_000
const DEFAULT_SWEEP_INTERVAL_MILLISECONDS = 60_000
const LISTENER_RECONNECT_DELAY_MILLISECONDS = 5_000
const MAXIMUM_ERROR_MESSAGE_LENGTH = 2_000

class JobTimeoutError extends Error {
  constructor(timeoutMilliseconds) {
    super(`The job did not finish within ${timeoutMilliseconds} ms.`)
    this.name = 'JobTimeoutError'
  }
}

// Exponential backoff with jitter: the delay doubles each attempt up to the maximum, then a random part
// spreads retries out so failed jobs do not all come back at the same moment. Result is in
// [half the delay, the delay].
export function computeRetryDelayMilliseconds(
  attemptCount,
  { retryBaseDelayMilliseconds, retryMaximumDelayMilliseconds },
  randomNumber = Math.random(),
) {
  const exponentialDelay = retryBaseDelayMilliseconds * 2 ** Math.max(0, attemptCount - 1)
  const cappedDelay = Math.min(retryMaximumDelayMilliseconds, exponentialDelay)
  return Math.round(cappedDelay / 2 + (cappedDelay / 2) * randomNumber)
}

export function createJobWorker({
  pool,
  connectionString,
  // TLS options for the LISTEN connection, the same as the pool's (environmentConfig.databasePool.ssl).
  ssl = false,
  handlers,
  workerId = `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`,
  pollIntervalMilliseconds = 5_000,
  reapIntervalMilliseconds = 15_000,
  leaseGraceMilliseconds = LEASE_GRACE_MILLISECONDS,
  logger = applicationLogger,
}) {
  const queues = new Map(
    Object.entries(handlers).map(([queueName, definition]) => {
      if (typeof definition?.handle !== 'function') {
        throw new Error(`The job queue "${queueName}" has no handle function.`)
      }
      return [
        queueName,
        {
          queueName,
          ...DEFAULT_QUEUE_DEFINITION,
          ...definition,
          // job id -> { job, promise }: the attempts this worker is running for the queue.
          runningAttempts: new Map(),
          isFilling: false,
          isFillRequested: false,
        },
      ]
    }),
  )

  let isRunning = false
  let pollTimer = null
  let reapTimer = null
  let sweepTimers = []
  let listenerClient = null
  let listenerReconnectTimer = null

  // Claims jobs until the queue is full or nothing is ready. Calls that arrive while it runs are folded into
  // one more pass, so a notification is never lost and two passes never claim at the same time.
  async function fillQueue(queue) {
    if (queue.isFilling) {
      queue.isFillRequested = true
      return
    }
    queue.isFilling = true
    try {
      do {
        queue.isFillRequested = false
        while (isRunning && queue.runningAttempts.size < queue.concurrency) {
          const jobRow = await claimNextJob(pool, {
            queueName: queue.queueName,
            workerId,
            leaseMilliseconds: queue.timeoutMilliseconds + leaseGraceMilliseconds,
            perBusinessConcurrency: queue.perBusinessConcurrency,
          })
          if (!jobRow) {
            break
          }
          startAttempt(queue, jobRow)
        }
      } while (isRunning && queue.isFillRequested)
    } catch (error) {
      // The database may be down. The next poll tries again.
      logger.error(`Job worker ${workerId} could not claim from queue ${queue.queueName}:`, error.message)
    } finally {
      queue.isFilling = false
    }
  }

  function fillAllQueues() {
    for (const queue of queues.values()) {
      fillQueue(queue)
    }
  }

  function startAttempt(queue, jobRow) {
    const promise = runAttempt(queue, jobRow).finally(() => {
      queue.runningAttempts.delete(jobRow.id)
      if (isRunning) {
        fillQueue(queue)
      }
    })
    queue.runningAttempts.set(jobRow.id, { jobRow, promise })
  }

  async function runAttempt(queue, jobRow) {
    const leaseToken = jobRow.lease_token
    const attemptStartedAt = Date.now()
    const abortController = new AbortController()
    let timeoutTimer
    const timeoutPromise = new Promise((_resolve, reject) => {
      timeoutTimer = setTimeout(() => {
        const timeoutError = new JobTimeoutError(queue.timeoutMilliseconds)
        abortController.abort(timeoutError)
        reject(timeoutError)
      }, queue.timeoutMilliseconds)
    })

    try {
      const handled = await Promise.race([
        completeOnConflict(
          queue,
          jobRow,
          runForBusiness(jobRow.business_id, () => queue.handle(toJob(jobRow), { signal: abortController.signal })),
        ),
        timeoutPromise,
      ])
      const isRecorded = await completeJob(pool, { jobId: jobRow.id, leaseToken })
      if (!isRecorded) {
        logger.warn(`Job ${jobRow.id} (${queue.queueName}) finished after its lease was taken over.`)
      }
      recordJobAttempt({
        queueName: queue.queueName,
        outcome: isRecorded ? handled.outcome : 'lease_lost',
        durationMilliseconds: Date.now() - attemptStartedAt,
      })
    } catch (error) {
      const isFinalAttempt = await recordFailedAttempt(queue, jobRow, error)
      recordJobAttempt({
        queueName: queue.queueName,
        outcome: isFinalAttempt ? 'failed' : 'retry',
        durationMilliseconds: Date.now() - attemptStartedAt,
      })
    } finally {
      clearTimeout(timeoutTimer)
    }
  }

  // A retry would meet the same conflict, for example a conversation that was resolved in the meantime.
  async function completeOnConflict(queue, jobRow, handlePromise) {
    try {
      await handlePromise
      return { outcome: 'succeeded' }
    } catch (error) {
      if (!(error instanceof ConflictError)) {
        throw error
      }
      logger.log?.(`Job ${jobRow.id} (${queue.queueName}) has nothing left to do: ${error.message}`)
      return { outcome: 'obsolete' }
    }
  }

  async function recordFailedAttempt(queue, jobRow, error) {
    const isRetryUseless = error instanceof PermanentJobError || error instanceof NotFoundError
    const isFinalAttempt = isRetryUseless || jobRow.attempt_count >= jobRow.maximum_attempt_count
    const retryDelayMilliseconds = isFinalAttempt ? null : computeRetryDelayMilliseconds(jobRow.attempt_count, queue)
    const errorMessage = String(error?.message ?? error).slice(0, MAXIMUM_ERROR_MESSAGE_LENGTH)

    const logLine = `Job ${jobRow.id} (${queue.queueName}) attempt ${jobRow.attempt_count}/${jobRow.maximum_attempt_count} failed`
    if (isFinalAttempt) {
      logger.error(`${logLine}, no retry:`, error)
    } else {
      logger.warn(`${logLine}, retry in ${retryDelayMilliseconds} ms:`, errorMessage)
    }

    try {
      const isRecorded = await failJob(pool, { jobId: jobRow.id, leaseToken: jobRow.lease_token, errorMessage, retryDelayMilliseconds })
      if (isFinalAttempt && isRecorded) {
        await runPermanentFailureHook(queue, toJob({ ...jobRow, status: 'failed' }))
      }
    } catch (recordError) {
      // The lease will expire and the reaper puts the job back (or fails it, and runs the hook then).
      logger.error(`Job worker ${workerId} could not record the failure of job ${jobRow.id}:`, recordError.message)
    }
    return isFinalAttempt
  }

  async function runPermanentFailureHook(queue, job) {
    if (typeof queue?.onPermanentFailure !== 'function') {
      return
    }
    try {
      await runForBusiness(job.businessId, () => queue.onPermanentFailure(job))
    } catch (error) {
      logger.error(`The permanent-failure hook of job ${job.id} (${job.queueName}) failed:`, error)
    }
  }

  async function sweepQueue(queue) {
    try {
      await queue.sweep()
    } catch (error) {
      logger.error(`The sweep of queue ${queue.queueName} failed:`, error)
    }
  }

  async function reap() {
    try {
      const reapedRows = await reapExpiredJobs(pool)
      for (const reapedRow of reapedRows) {
        logger.warn(`Job ${reapedRow.id} (${reapedRow.queue_name}) lost its worker; now ${reapedRow.status}.`)
        if (reapedRow.status === 'failed') {
          await runPermanentFailureHook(queues.get(reapedRow.queue_name), toJob(reapedRow))
        }
      }
      if (reapedRows.length > 0) {
        fillAllQueues()
      }
    } catch (error) {
      logger.error(`Job worker ${workerId} could not reap expired jobs:`, error.message)
    }
  }

  // A dedicated connection, not one from the pool: LISTEN needs a session that stays open.
  async function connectListener() {
    const client = new Client({ connectionString, ssl })
    client.on('notification', (notification) => {
      const queue = queues.get(notification.payload)
      if (queue && isRunning) {
        fillQueue(queue)
      }
    })
    client.on('error', (error) => {
      logger.error(`Job worker ${workerId} lost its LISTEN connection:`, error.message)
      scheduleListenerReconnect(client)
    })
    try {
      await client.connect()
      await client.query(`LISTEN ${JOBS_QUEUED_CHANNEL}`)
      listenerClient = client
    } catch (error) {
      // Polling still finds the jobs, only later. Keep trying to listen.
      logger.error(`Job worker ${workerId} could not LISTEN for new jobs:`, error.message)
      scheduleListenerReconnect(client)
    }
  }

  function scheduleListenerReconnect(failedClient) {
    failedClient.end().catch(() => {})
    if (listenerClient === failedClient) {
      listenerClient = null
    }
    if (!isRunning || listenerReconnectTimer) {
      return
    }
    listenerReconnectTimer = setTimeout(() => {
      listenerReconnectTimer = null
      if (isRunning) {
        connectListener().then(fillAllQueues)
      }
    }, LISTENER_RECONNECT_DELAY_MILLISECONDS)
  }

  async function start() {
    if (isRunning) {
      return
    }
    isRunning = true
    await connectListener()
    pollTimer = setInterval(fillAllQueues, pollIntervalMilliseconds)
    reapTimer = setInterval(reap, reapIntervalMilliseconds)
    sweepTimers = [...queues.values()]
      .filter((queue) => typeof queue.sweep === 'function')
      .map((queue) => setInterval(() => sweepQueue(queue), queue.sweepIntervalMilliseconds ?? DEFAULT_SWEEP_INTERVAL_MILLISECONDS))
    await reap()
    fillAllQueues()
    logger.log?.(`Job worker ${workerId} started for queues: ${[...queues.keys()].join(', ') || '(none)'}`)
  }

  // Stops claiming, waits up to graceMilliseconds for running jobs, then gives the unfinished ones back
  // to the queue without counting the attempt, so another worker can run them at once.
  async function stop({ graceMilliseconds = 10_000 } = {}) {
    if (!isRunning) {
      return
    }
    isRunning = false
    clearInterval(pollTimer)
    clearInterval(reapTimer)
    sweepTimers.forEach(clearInterval)
    sweepTimers = []
    clearTimeout(listenerReconnectTimer)
    listenerReconnectTimer = null
    if (listenerClient) {
      const client = listenerClient
      listenerClient = null
      await client.end().catch(() => {})
    }

    const runningAttempts = [...queues.values()].flatMap((queue) => [...queue.runningAttempts.values()])
    let graceTimer
    const graceEnded = new Promise((resolve) => {
      graceTimer = setTimeout(resolve, graceMilliseconds)
    })
    await Promise.race([Promise.allSettled(runningAttempts.map((attempt) => attempt.promise)), graceEnded])
    clearTimeout(graceTimer)

    const unfinishedAttempts = [...queues.values()].flatMap((queue) => [...queue.runningAttempts.values()])
    await Promise.allSettled(
      unfinishedAttempts.map(({ jobRow }) =>
        releaseJob(pool, { jobId: jobRow.id, leaseToken: jobRow.lease_token }).catch((error) => {
          logger.error(`Job worker ${workerId} could not release job ${jobRow.id}:`, error.message)
        }),
      ),
    )
  }

  return { workerId, start, stop }
}
