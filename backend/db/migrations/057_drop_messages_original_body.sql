-- Issue #190: never written and never read. The text before a review is kept in draft revisions (migration 010).
ALTER TABLE messages DROP COLUMN original_body;
