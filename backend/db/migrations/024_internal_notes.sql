-- Issue #221: internal notes get their first code. The table exists since 001.
-- The page query reads one conversation's notes newest first, so the index covers its order.
DROP INDEX internal_notes_conversation_idx;
CREATE INDEX internal_notes_conversation_page_idx
  ON internal_notes (business_id, conversation_id, created_at DESC, id DESC);
