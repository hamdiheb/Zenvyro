-- Background job queue (#37). One table, used as a transactional outbox: a job is inserted in the same
-- transaction as the write that needs it, so the write and its job commit or roll back together.
-- Workers claim jobs with FOR UPDATE SKIP LOCKED (src/repositories/jobsRepository.js).
--
--   business_id            the tenant the job works for. NULL only for platform jobs (for example cleanup)
--                          that belong to no business. Deleting a business deletes its jobs.
--   status                 queued -> running -> succeeded | failed, or queued -> cancelled | superseded.
--                          A failed attempt with attempts left goes back to queued with a later run_at.
--   priority               lower runs first. Default 100.
--   run_at                 the job is not claimed before this time (retry backoff and delayed jobs).
--   locked_by              the worker that holds the job, for diagnosis.
--   locked_until           end of the lease. A running job past it is put back by the reaper (worker died).
--   lease_token            new for every claim. A worker can only finish a job while it still holds the
--                          same token, so a worker whose lease was taken over cannot overwrite the result.
--   dedupe_key             at most one queued or running job per (queue_name, business_id, dedupe_key).
--   last_error             message of the last failed attempt, kept for inspection.

CREATE TABLE jobs (
  id bigserial PRIMARY KEY,
  business_id uuid REFERENCES businesses (id) ON DELETE CASCADE,
  queue_name text NOT NULL CHECK (queue_name ~ '^[a-z][a-z0-9_]*$'),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled', 'superseded')),
  priority smallint NOT NULL DEFAULT 100,
  run_at timestamptz NOT NULL DEFAULT now(),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  maximum_attempt_count integer NOT NULL DEFAULT 5 CHECK (maximum_attempt_count >= 1),
  locked_by text,
  locked_until timestamptz,
  lease_token uuid,
  dedupe_key text,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  -- A lease exists exactly while the job runs.
  CONSTRAINT jobs_lease_only_while_running CHECK (
    (status = 'running') = (locked_by IS NOT NULL AND locked_until IS NOT NULL AND lease_token IS NOT NULL)
  )
);

-- Claiming: the next ready job of a queue.
CREATE INDEX jobs_ready_idx ON jobs (queue_name, priority, run_at) WHERE status = 'queued';
-- The reaper: running jobs whose lease has ended.
CREATE INDEX jobs_running_locked_until_idx ON jobs (locked_until) WHERE status = 'running';
-- The per-business cap: how many jobs of one business run in one queue.
CREATE INDEX jobs_running_business_idx ON jobs (queue_name, business_id) WHERE status = 'running';
-- Dedupe among active jobs. NULLS NOT DISTINCT so platform jobs (business_id NULL) are deduplicated too.
CREATE UNIQUE INDEX jobs_active_dedupe_key ON jobs (queue_name, business_id, dedupe_key) NULLS NOT DISTINCT
  WHERE status IN ('queued', 'running') AND dedupe_key IS NOT NULL;
