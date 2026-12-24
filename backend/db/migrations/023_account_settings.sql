-- Issue #206: account settings. A staff member can change their name, email and password, and see and end their
-- own sessions.
--
-- sessions.user_agent and last_seen_at: enough for the person to tell their own devices apart on the sessions list.
-- No IP address is stored. last_seen_at is refreshed at most every few minutes, not on every request.
ALTER TABLE sessions ADD COLUMN user_agent text CHECK (char_length(user_agent) <= 512);
ALTER TABLE sessions ADD COLUMN last_seen_at timestamptz NOT NULL DEFAULT now();

-- Changing the email: the new address only replaces the old one once its link is used, so nobody can move an
-- account to an inbox they cannot read, and a typo cannot lock the person out. Same token rules as email
-- verification: random, only its SHA-256 hash stored, single use, expiring, at most one open per user.
CREATE TABLE email_change_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  new_email text NOT NULL,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CHECK (expires_at > created_at),
  FOREIGN KEY (business_id, user_id) REFERENCES users (business_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX email_change_tokens_open_user_idx
  ON email_change_tokens (user_id)
  WHERE used_at IS NULL;
