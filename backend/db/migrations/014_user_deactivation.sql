-- Issue #175: removing a staff member deactivates them instead of deleting the row.
-- Deleting failed for anyone who had sent a reply (messages, draft approvals and config versions point at
-- the user without ON DELETE), and would have erased who did what. A deactivated user keeps their name on
-- history, cannot sign in, and has no sessions.
--
-- The email is unique among active users only, so a removed person can be invited again later (as a new
-- user row; the old row keeps the history).

ALTER TABLE users ADD COLUMN deactivated_at timestamptz;

ALTER TABLE users DROP CONSTRAINT users_email_key;
CREATE UNIQUE INDEX users_active_email_key ON users (email) WHERE deactivated_at IS NULL;
