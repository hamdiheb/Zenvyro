-- migrate:no-transaction
-- Issue #187: replaced by conversation_events_newest_idx.
DROP INDEX CONCURRENTLY IF EXISTS conversation_events_conversation_idx;
