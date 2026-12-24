-- Issue #201: password reset. A staff member asks for a reset link by email; the link carries a random token
-- that works once and expires after an hour. Only its SHA-256 hash is stored, the same rule as sessions and
-- invitations. Resetting ends every session of the user.
--
-- business_id is kept (NOT NULL, composite key to users) so the table follows the tenant rules (#4).
CREATE TABLE password_reset_tokens (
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
CREATE UNIQUE INDEX password_reset_tokens_open_user_idx
  ON password_reset_tokens (user_id)
  WHERE used_at IS NULL;
