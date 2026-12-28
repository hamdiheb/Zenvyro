-- migrate:no-transaction
-- Issue #187: every read of a conversation's messages filters by business and orders by created_at DESC, id DESC. This index
-- gives exactly that order, so nothing is sorted. It replaces messages_conversation_created_idx (next migration).
CREATE INDEX CONCURRENTLY IF NOT EXISTS messages_business_conversation_newest_idx
  ON messages (business_id, conversation_id, created_at DESC, id DESC);
