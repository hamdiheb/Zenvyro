-- Issue #210: how long a business keeps resolved conversations, in months after they were resolved. The maintenance
-- queue (jobs/maintenanceJob.js) deletes older ones, and everything else that has passed its keeping time.
ALTER TABLE businesses ADD COLUMN conversation_retention_months integer NOT NULL DEFAULT 24
  CONSTRAINT businesses_conversation_retention_months_check CHECK (conversation_retention_months BETWEEN 1 AND 120);

-- A shorter period deletes data, so a change is recorded: details { "fromMonths": 24, "toMonths": 12 }.
ALTER TABLE data_request_audit_log DROP CONSTRAINT data_request_audit_log_action_check;
ALTER TABLE data_request_audit_log ADD CONSTRAINT data_request_audit_log_action_check CHECK (action IN (
  'customer_exported',
  'customer_deleted',
  'workspace_deletion_scheduled',
  'workspace_deletion_cancelled',
  'workspace_deleted',
  'conversation_retention_changed'
));

-- What the maintenance queue looks for.
CREATE INDEX conversations_resolved_at_idx ON conversations (resolved_at) WHERE status = 'resolved';
CREATE INDEX ai_runs_unpurged_created_at_idx ON ai_runs (created_at) WHERE payloads_purged_at IS NULL;
CREATE INDEX jobs_finished_at_idx ON jobs (finished_at) WHERE finished_at IS NOT NULL;
