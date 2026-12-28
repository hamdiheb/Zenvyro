-- migrate:no-transaction
-- Issue #187: replaced by messages_business_conversation_newest_idx.
DROP INDEX CONCURRENTLY IF EXISTS messages_conversation_created_idx;
