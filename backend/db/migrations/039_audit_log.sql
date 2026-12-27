-- Issue #211: who did what in a workspace. Sign-ins, invitations, role changes, removals, settings and key rotations.
-- Ids, the action and small facts only (for example the old and the new role). Never a name, an email, a message or a
-- secret. business_id has no foreign key, like data_request_audit_log: rows are kept for 2 years (the maintenance sweep
-- deletes older ones), also after a workspace is deleted.
CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  business_id uuid NOT NULL,
  -- The staff member who did it. NULL when nobody was signed in.
  actor_user_id uuid,
  -- dotted lowercase words, for example team.role_changed
  action text NOT NULL CHECK (action ~ '^[a-z_]+\.[a-z_]+$'),
  target_type text CHECK (target_type IN ('user', 'invitation', 'business', 'widget', 'ai_settings')),
  target_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_business_idx ON audit_log (business_id, id DESC);
CREATE INDEX audit_log_business_action_idx ON audit_log (business_id, action, id DESC);
CREATE INDEX audit_log_created_at_idx ON audit_log (created_at);

-- Rows are never edited. Deleting old rows (retention) is the only change allowed.
CREATE FUNCTION reject_audit_log_update() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_log rows are append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER audit_log_append_only
  BEFORE UPDATE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION reject_audit_log_update();
