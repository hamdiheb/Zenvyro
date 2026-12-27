-- Issue #216: the visitor's rating of a resolved conversation. csat_score (1 to 5) exists since migration 001.
-- The row keeps the latest rating. A conversation that is reopened and resolved again can be rated again, and every
-- score stays in conversation_events as csat_rated { "score": 4 }. The comment is only here.
ALTER TABLE conversations
  ADD COLUMN csat_comment text CONSTRAINT conversations_csat_comment_check CHECK (char_length(csat_comment) <= 1000),
  ADD COLUMN csat_rated_at timestamptz;

ALTER TABLE conversation_events DROP CONSTRAINT conversation_events_event_type_check;
ALTER TABLE conversation_events ADD CONSTRAINT conversation_events_event_type_check CHECK (event_type IN (
  'mode_changed', 'status_changed', 'assigned', 'escalated', 'draft_sent', 'review_bypassed', 'csat_rated'
));

-- The average of the last 30 days.
CREATE INDEX conversations_csat_rated_idx ON conversations (business_id, csat_rated_at) WHERE csat_rated_at IS NOT NULL;
