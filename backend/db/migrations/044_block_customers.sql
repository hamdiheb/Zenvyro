-- Issue #166: a manager can block a customer. Their chat sessions stop working and their open chat is closed. A verified
-- customer (#217) cannot start a new chat either. An anonymous visitor who clears their browser is a new visitor: Zenvyro
-- keeps no IP address or device id to recognise them.
ALTER TABLE customers
  ADD COLUMN blocked_at timestamptz;

-- customer.blocked and customer.unblocked in the activity log (#211).
ALTER TABLE audit_log DROP CONSTRAINT audit_log_target_type_check;
ALTER TABLE audit_log
  ADD CONSTRAINT audit_log_target_type_check
  CHECK (target_type IN ('user', 'invitation', 'business', 'widget', 'ai_settings', 'customer'));
