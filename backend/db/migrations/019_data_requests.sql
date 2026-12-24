-- Issue #203: data subject requests (GDPR Articles 15 and 17).
--
-- 1. Workspace deletion waits 14 days, so a mistake can be undone. While it waits the widget is off and the
--    owner can cancel. deletion_requested_at is when the owner asked; deletion_due_at is when the workspace
--    and everything in it is deleted.
ALTER TABLE businesses
  ADD COLUMN deletion_requested_at timestamptz,
  ADD COLUMN deletion_due_at timestamptz,
  ADD CONSTRAINT businesses_deletion_pair
    CHECK ((deletion_requested_at IS NULL) = (deletion_due_at IS NULL));

CREATE INDEX businesses_deletion_due_idx ON businesses (deletion_due_at) WHERE deletion_due_at IS NOT NULL;

-- 2. The audit log of every export and deletion. It has no foreign keys on purpose: its rows must outlive the
--    customer, the staff member and the workspace they are about. It never holds a name, an email or a message,
--    only ids, the action, the time and counts. Rows are kept for 2 years, then deleted by the
--    workspace_deletion queue's sweep.
CREATE TABLE data_request_audit_log (
  id bigserial PRIMARY KEY,
  business_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN (
    'customer_exported',
    'customer_deleted',
    'workspace_deletion_scheduled',
    'workspace_deletion_cancelled',
    'workspace_deleted'
  )),
  -- The staff member who did it. NULL for the automatic workspace deletion.
  actor_user_id uuid,
  customer_id uuid,
  -- Counts only, for example { "conversationCount": 3, "messageCount": 41 }.
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT data_request_audit_log_customer_actions
    CHECK ((customer_id IS NOT NULL) = (action IN ('customer_exported', 'customer_deleted')))
);

CREATE INDEX data_request_audit_log_business_idx ON data_request_audit_log (business_id, created_at DESC, id DESC);
CREATE INDEX data_request_audit_log_created_at_idx ON data_request_audit_log (created_at);

-- Audit rows are never edited. Deleting old rows (retention) is the only change allowed.
CREATE FUNCTION reject_data_request_audit_update() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'data_request_audit_log rows are append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER data_request_audit_log_append_only
  BEFORE UPDATE ON data_request_audit_log
  FOR EACH ROW EXECUTE FUNCTION reject_data_request_audit_update();
