-- Issue #205: email verification. Until now an account was active at once, so anyone could sign up with an email
-- that is not theirs and keep the real person out (emails are unique).
--
-- users.email_verified_at: when the person proved they read that inbox (verify link, an emailed invitation they
-- accepted, or a password reset). Accounts that existed before this migration count as verified.
-- While a workspace's owner is unverified, its chat widget and AI mode stay off. A sign-up still unverified after
-- 7 days is deleted with its workspace, which frees the email.
ALTER TABLE users ADD COLUMN email_verified_at timestamptz;
UPDATE users SET email_verified_at = created_at;

CREATE INDEX users_unverified_owner_idx ON users (created_at) WHERE email_verified_at IS NULL AND role = 'owner';

-- An invitation accepted from its email proves the address; one whose link the inviter got (email off) does not.
ALTER TABLE user_invitations ADD COLUMN is_emailed boolean NOT NULL DEFAULT false;

-- Verify links: random token, only its SHA-256 hash stored, single use, expiring. Same rules as password reset.
CREATE TABLE email_verification_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CHECK (expires_at > created_at),
  FOREIGN KEY (business_id, user_id) REFERENCES users (business_id, id) ON DELETE CASCADE
);

-- At most one open token per user: asking again replaces it, so only the newest email works.
CREATE UNIQUE INDEX email_verification_tokens_open_user_idx
  ON email_verification_tokens (user_id)
  WHERE used_at IS NULL;
