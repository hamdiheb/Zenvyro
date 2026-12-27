-- Issue #215: analytics. Two facts were not recorded before: which business rules a reply followed, and why the
-- autopilot handed over (the stable code and the keyword of a keyword rule). Both go into conversation_events, so
-- the counts stay exact and need no copy of message text.
ALTER TABLE conversation_events DROP CONSTRAINT conversation_events_event_type_check;
ALTER TABLE conversation_events ADD CONSTRAINT conversation_events_event_type_check CHECK (event_type IN (
  'mode_changed', 'status_changed', 'assigned', 'escalated', 'draft_sent', 'review_bypassed', 'csat_rated', 'rule_used'
));

-- The analytics count conversations of one business created inside a date range (events already have an index).
CREATE INDEX conversations_business_created_idx ON conversations (business_id, created_at);
