-- Issue #222: canned responses get their first code. The table exists since 001 and is empty.
-- The shortcut is stored without its slash. The API also lowercases it, so /Refund and /refund are one shortcut.
ALTER TABLE canned_responses ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE canned_responses ADD CONSTRAINT canned_responses_shortcut_text_check
  CHECK (char_length(shortcut_text) BETWEEN 1 AND 40 AND shortcut_text !~ '[[:space:]/]');
ALTER TABLE canned_responses ADD CONSTRAINT canned_responses_body_check
  CHECK (char_length(body) BETWEEN 1 AND 5000);
