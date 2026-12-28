-- migrate:no-transaction
-- Issue #187: the events of a conversation are read newest first, one page at a time, by id. Ids follow the order of
-- writing, because every writer holds the conversation's row lock.
CREATE INDEX CONCURRENTLY IF NOT EXISTS conversation_events_newest_idx
  ON conversation_events (business_id, conversation_id, id DESC);
