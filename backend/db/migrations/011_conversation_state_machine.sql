-- Conversation state machine (#43). mode and status are two separate fields:
--   mode    ai | human: who owns the next reply.
--   status  open | pending | escalated | resolved. Every allowed move is in src/services/conversationStateMachine.js.
--
--   conversations.escalated_at / escalation_reason   the latest escalation. Kept after the conversation leaves
--                                                     escalated, so the history stays readable on the row.
--   conversations.mode_changed_at                     the last time mode changed (takeover, hand-back,
--                                                     escalation, reopen in the default mode).
--   business_ai_settings.hand_back_policy             Q8: who may hand a conversation back to the AI.
--                                                     all_staff (default) or managers_only.
--   conversation_events.event_type                    now limited to the known event types.

ALTER TABLE conversations
  ADD COLUMN escalated_at timestamptz,
  ADD COLUMN escalation_reason text CHECK (char_length(escalation_reason) <= 500),
  ADD COLUMN mode_changed_at timestamptz;

ALTER TABLE business_ai_settings
  ADD COLUMN hand_back_policy text NOT NULL DEFAULT 'all_staff'
    CHECK (hand_back_policy IN ('all_staff', 'managers_only'));

ALTER TABLE conversation_events DROP CONSTRAINT conversation_events_event_type_check;
ALTER TABLE conversation_events ADD CONSTRAINT conversation_events_event_type_check
  CHECK (event_type IN ('mode_changed', 'status_changed', 'assigned', 'escalated', 'draft_sent', 'review_bypassed'));
