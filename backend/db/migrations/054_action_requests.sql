-- Issue #236: requests for something only a person may do, such as a refund. The AI or a staff member asks, an owner or
-- admin approves or rejects, and a person carries it out and marks it as done. Zenvyro itself never executes one.

CREATE TABLE action_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  conversation_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('refund', 'cancellation', 'other')),
  order_name text CHECK (char_length(order_name) <= 40),
  -- Written by a staff member. NULL when the AI asked: its words could be steered by the customer.
  details text CHECK (char_length(details) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'completed')),
  requested_by_type text NOT NULL CHECK (requested_by_type IN ('ai', 'agent')),
  requested_by_user_id uuid,
  decided_by_user_id uuid,
  decided_at timestamptz,
  decision_note text CHECK (char_length(decision_note) <= 500),
  completed_by_user_id uuid,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT action_requests_times_check CHECK (
    (status = 'pending') = (decided_at IS NULL) AND (status = 'completed') = (completed_at IS NOT NULL)
  ),
  FOREIGN KEY (business_id, conversation_id) REFERENCES conversations (business_id, id) ON DELETE CASCADE,
  FOREIGN KEY (business_id, requested_by_user_id) REFERENCES users (business_id, id) ON DELETE SET NULL (requested_by_user_id),
  FOREIGN KEY (business_id, decided_by_user_id) REFERENCES users (business_id, id) ON DELETE SET NULL (decided_by_user_id),
  FOREIGN KEY (business_id, completed_by_user_id) REFERENCES users (business_id, id) ON DELETE SET NULL (completed_by_user_id)
);
CREATE INDEX action_requests_status_page_idx ON action_requests (business_id, status, created_at DESC, id DESC);
CREATE INDEX action_requests_conversation_idx ON action_requests (business_id, conversation_id, created_at DESC, id DESC);

ALTER TABLE conversation_events DROP CONSTRAINT conversation_events_event_type_check;
ALTER TABLE conversation_events ADD CONSTRAINT conversation_events_event_type_check CHECK (
  event_type IN ('mode_changed', 'status_changed', 'assigned', 'escalated', 'draft_sent', 'review_bypassed', 'csat_rated', 'rule_used', 'team_changed',
    'action_requested', 'action_approved', 'action_rejected', 'action_completed')
);
ALTER TABLE audit_log DROP CONSTRAINT audit_log_target_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_target_type_check CHECK (
  target_type IN ('user', 'invitation', 'business', 'widget', 'ai_settings', 'customer', 'action_request')
);
