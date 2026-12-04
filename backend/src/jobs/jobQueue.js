import {
  findActiveJobByDedupeKey,
  finishQueuedJobs,
  insertJobUnlessDuplicate,
  notifyJobQueued,
} from '../repositories/jobsRepository.js'

// The public API of the job queue for code that creates or cancels work. The worker side is jobWorker.js.
//
// Outbox rule: pass the transaction client of the write that needs the job. The job then commits with
// that write and disappears with its rollback, so there is never a saved message without its job, or a
// job for a message that was never saved. Workers are woken by NOTIFY, which Postgres sends only on COMMIT.

// The channel workers LISTEN on. The payload of each notification is the queue name.
export const JOBS_QUEUED_CHANNEL = 'jobs_queued'

const QUEUE_NAME_PATTERN = /^[a-z][a-z0-9_]*$/
const DEFAULT_PRIORITY = 100
const DEFAULT_MAXIMUM_ATTEMPT_COUNT = 5
// A dedupe slot can free up between the failed insert and the lookup (the active job just finished).
// Then the insert is tried again. Two tries are enough unless jobs finish within microseconds.
const MAXIMUM_ENQUEUE_TRIES = 3

// Adds a job. Returns { job, isDuplicate }.
//   queueName            which handler runs it (lowercase snake_case, for example 'autopilot_reply').
//   businessId           the tenant, or null for platform jobs. Also scopes dedupeKey and the tenant cap.
//   payload              JSON for the handler. Keep it to ids: handlers read current data when they run.
//   dedupeKey            optional. While a job with the same queue, business and key is queued or running,
//                        no new job is added and that job is returned with isDuplicate: true.
//   runAt                optional Date: do not run before this time.
//   priority             lower runs first. Default 100.
//   maximumAttemptCount  attempts before the job is failed for good. Default 5.
export async function enqueueJob(
  transactionClient,
  {
    queueName,
    businessId = null,
    payload = {},
    dedupeKey = null,
    runAt = null,
    priority = DEFAULT_PRIORITY,
    maximumAttemptCount = DEFAULT_MAXIMUM_ATTEMPT_COUNT,
  },
) {
  if (!QUEUE_NAME_PATTERN.test(queueName ?? '')) {
    throw new Error(`Invalid job queue name "${queueName}". Use lowercase snake_case.`)
  }

  for (let tryNumber = 1; tryNumber <= MAXIMUM_ENQUEUE_TRIES; tryNumber += 1) {
    const insertedRow = await insertJobUnlessDuplicate(transactionClient, {
      queueName,
      businessId,
      payload,
      dedupeKey,
      priority,
      runAt,
      maximumAttemptCount,
    })
    if (insertedRow) {
      await notifyJobQueued(transactionClient, { channel: JOBS_QUEUED_CHANNEL, queueName })
      return { job: toJob(insertedRow), isDuplicate: false }
    }

    const activeRow = await findActiveJobByDedupeKey(transactionClient, { queueName, businessId, dedupeKey })
    if (activeRow) {
      return { job: toJob(activeRow), isDuplicate: true }
    }
  }

  throw new Error(`Could not enqueue a "${queueName}" job: its dedupe key kept changing hands.`)
}

// Cancels queued jobs, for example the AI jobs of a conversation when an agent takes it over.
// Call it in the same transaction as the change that makes them pointless. Returns how many were cancelled.
// See finishQueuedJobs for the filters.
export async function cancelQueuedJobs(transactionClient, { businessId, queueNames, dedupeKey, payloadContains }) {
  return finishQueuedJobs(transactionClient, {
    status: 'cancelled',
    businessId,
    queueNames,
    dedupeKey,
    payloadContains,
  })
}

// Marks queued jobs superseded: newer work replaced them, for example the review of an older draft revision
// once a new revision is saved. Same filters and rules as cancelQueuedJobs.
export async function supersedeQueuedJobs(transactionClient, { businessId, queueNames, dedupeKey, payloadContains }) {
  return finishQueuedJobs(transactionClient, {
    status: 'superseded',
    businessId,
    queueNames,
    dedupeKey,
    payloadContains,
  })
}

// The job as handlers and callers see it. id is a string (Postgres bigint).
export function toJob(jobRow) {
  return {
    id: jobRow.id,
    queueName: jobRow.queue_name,
    businessId: jobRow.business_id,
    payload: jobRow.payload,
    status: jobRow.status,
    dedupeKey: jobRow.dedupe_key,
    attemptCount: jobRow.attempt_count,
    maximumAttemptCount: jobRow.maximum_attempt_count,
    runAt: jobRow.run_at,
    createdAt: jobRow.created_at,
  }
}
