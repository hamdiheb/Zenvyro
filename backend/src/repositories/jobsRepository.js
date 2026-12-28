// SQL for the jobs table (the background job queue, #37). The executor is either the pool or a transaction
// client. Enqueue and cancel are meant to run on the caller's transaction client (outbox pattern); claim,
// finish and reap are run by the worker on the pool, one statement each.
//
// Every statement that finishes a running job checks lease_token, the token its claim wrote. If the lease
// ended and another worker took the job over, the old worker's update matches no row and changes nothing.

const JOB_COLUMNS_SQL = `id, business_id, queue_name, payload, status, priority, run_at, attempt_count,
  maximum_attempt_count, locked_by, locked_until, lease_token, dedupe_key, last_error, created_at, finished_at`

const LEASE_EXPIRED_ERROR_MESSAGE = 'The lease expired before the job finished (the worker stopped or was too slow).'

// Inserts a job, unless a queued or running job with the same (queue_name, business_id, dedupe_key) exists.
// Returns the new row, or undefined when the dedupe key was taken.
export async function insertJobUnlessDuplicate(
  databaseExecutor,
  { queueName, businessId, payload, dedupeKey, priority, runAt, maximumAttemptCount },
) {
  const result = await databaseExecutor.query(
    `INSERT INTO jobs (queue_name, business_id, payload, dedupe_key, priority, run_at, maximum_attempt_count)
     VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, now()), $7)
     ON CONFLICT (queue_name, business_id, dedupe_key)
       WHERE status IN ('queued', 'running') AND dedupe_key IS NOT NULL
       DO NOTHING
     RETURNING ${JOB_COLUMNS_SQL}`,
    [queueName, businessId, payload, dedupeKey, priority, runAt, maximumAttemptCount],
  )
  return result.rows[0]
}

// The queued or running job that holds this dedupe key, or undefined.
export async function findActiveJobByDedupeKey(databaseExecutor, { queueName, businessId, dedupeKey }) {
  const result = await databaseExecutor.query(
    `SELECT ${JOB_COLUMNS_SQL}
     FROM jobs
     WHERE queue_name = $1 AND business_id IS NOT DISTINCT FROM $2 AND dedupe_key = $3
       AND status IN ('queued', 'running')`,
    [queueName, businessId, dedupeKey],
  )
  return result.rows[0]
}

// Wakes the workers listening on the channel. NOTIFY inside a transaction is only delivered on COMMIT,
// and dropped on ROLLBACK, so workers never wake up for a job that does not exist.
export async function notifyJobQueued(databaseExecutor, { channel, queueName }) {
  await databaseExecutor.query('SELECT pg_notify($1, $2)', [channel, queueName])
}

// Moves queued jobs to a final status (cancelled or superseded) and returns how many changed.
// Running jobs are left alone: their handler re-checks the state before it commits its result.
// Filters: one business (NULL for platform jobs), one or more queues, and optionally a dedupe key and a
// payload that must contain the given JSON (for example { conversationId }).
export async function finishQueuedJobs(
  databaseExecutor,
  { status, businessId, queueNames, dedupeKey = null, payloadContains = null },
) {
  const result = await databaseExecutor.query(
    `UPDATE jobs
     SET status = $1, finished_at = now()
     WHERE business_id IS NOT DISTINCT FROM $2
       AND queue_name = ANY($3::text[])
       AND status = 'queued'
       AND ($4::text IS NULL OR dedupe_key = $4)
       AND ($5::jsonb IS NULL OR payload @> $5::jsonb)`,
    [status, businessId, queueNames, dedupeKey, payloadContains],
  )
  return result.rowCount
}

// Claims the next ready job of a queue for one worker, or returns undefined.
// Order: priority (lower first), then run_at, then id. SKIP LOCKED lets several workers claim at once
// without waiting for each other. A business that already has perBusinessConcurrency running jobs in this
// queue is skipped, so one busy tenant cannot take every slot. Those businesses are found once per claim, not once per
// waiting job (#188), so a long backlog of one business does not slow the claims down. With several workers the cap is soft:
// two claims at the same moment can both see the last free slot.
export async function claimNextJob(
  databaseExecutor,
  { queueName, workerId, leaseMilliseconds, perBusinessConcurrency },
) {
  const result = await databaseExecutor.query(
    `UPDATE jobs
     SET status = 'running',
         attempt_count = attempt_count + 1,
         locked_by = $2,
         locked_until = now() + $3 * interval '1 millisecond',
         lease_token = gen_random_uuid()
     WHERE id = (
       SELECT candidate.id
       FROM jobs AS candidate
       WHERE candidate.queue_name = $1
         AND candidate.status = 'queued'
         AND candidate.run_at <= now()
         AND (
           candidate.business_id IS NULL
           OR candidate.business_id <> ALL (ARRAY(
             SELECT running_job.business_id
             FROM jobs AS running_job
             WHERE running_job.queue_name = $1
               AND running_job.business_id IS NOT NULL
               AND running_job.status = 'running'
             GROUP BY running_job.business_id
             HAVING count(*) >= $4
           ))
         )
       ORDER BY candidate.priority, candidate.run_at, candidate.id
       LIMIT 1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING ${JOB_COLUMNS_SQL}`,
    [queueName, workerId, leaseMilliseconds, perBusinessConcurrency],
  )
  return result.rows[0]
}

// Marks a job succeeded. Returns false when the worker no longer holds the lease.
export async function completeJob(databaseExecutor, { jobId, leaseToken }) {
  const result = await databaseExecutor.query(
    `UPDATE jobs
     SET status = 'succeeded', finished_at = now(), locked_by = NULL, locked_until = NULL, lease_token = NULL
     WHERE id = $1 AND status = 'running' AND lease_token = $2`,
    [jobId, leaseToken],
  )
  return result.rowCount === 1
}

// Records a failed attempt. With retryDelayMilliseconds the job goes back to queued and runs again after
// the delay. Without it (null) the job is failed for good and kept for inspection.
// Returns false when the worker no longer holds the lease.
export async function failJob(databaseExecutor, { jobId, leaseToken, errorMessage, retryDelayMilliseconds }) {
  const result = await databaseExecutor.query(
    `UPDATE jobs
     SET status = CASE WHEN $4::double precision IS NULL THEN 'failed' ELSE 'queued' END,
         run_at = CASE WHEN $4::double precision IS NULL THEN run_at
                       ELSE now() + $4::double precision * interval '1 millisecond' END,
         finished_at = CASE WHEN $4::double precision IS NULL THEN now() END,
         last_error = $3,
         locked_by = NULL, locked_until = NULL, lease_token = NULL
     WHERE id = $1 AND status = 'running' AND lease_token = $2`,
    [jobId, leaseToken, errorMessage, retryDelayMilliseconds],
  )
  return result.rowCount === 1
}

// Gives a job back without counting the attempt, for a worker that shuts down before the job finished.
// Returns false when the worker no longer holds the lease.
export async function releaseJob(databaseExecutor, { jobId, leaseToken }) {
  const result = await databaseExecutor.query(
    `UPDATE jobs
     SET status = 'queued', run_at = now(), attempt_count = attempt_count - 1,
         locked_by = NULL, locked_until = NULL, lease_token = NULL
     WHERE id = $1 AND status = 'running' AND lease_token = $2`,
    [jobId, leaseToken],
  )
  return result.rowCount === 1
}

// Puts back every running job whose lease has ended: its worker died or hung. A job with no attempts left
// is failed instead. Any worker may run this; it is safe to run concurrently. Returns the changed rows.
export async function reapExpiredJobs(databaseExecutor) {
  const result = await databaseExecutor.query(
    `UPDATE jobs
     SET status = CASE WHEN attempt_count >= maximum_attempt_count THEN 'failed' ELSE 'queued' END,
         finished_at = CASE WHEN attempt_count >= maximum_attempt_count THEN now() END,
         run_at = now(),
         last_error = $1,
         locked_by = NULL, locked_until = NULL, lease_token = NULL
     WHERE status = 'running' AND locked_until < now()
     RETURNING ${JOB_COLUMNS_SQL}`,
    [LEASE_EXPIRED_ERROR_MESSAGE],
  )
  return result.rows
}

// Replaces a job's payload with a small marker, for jobs whose payload holds secrets or personal data
// (an email's link and recipient). Called once the job no longer needs it: after success or final failure.
export async function redactJobPayload(databaseExecutor, { jobId, keptPayload }) {
  await databaseExecutor.query(
    `UPDATE jobs SET payload = $2::jsonb WHERE id = $1`,
    [jobId, JSON.stringify({ ...keptPayload, isRedacted: true })],
  )
}
