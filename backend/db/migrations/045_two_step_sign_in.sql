-- Issue #162: two-step sign-in with an authenticator app (TOTP), switched on by each person for their own account.
--
-- encrypted_secret: AES-256-GCM with the key from the environment, because the server has to read it to check a code.
-- confirmed_at: NULL until the person typed a first correct code. Only a confirmed row asks for a code at sign-in.
-- last_used_step: the 30-second step of the last accepted code, so no code works twice.
-- recovery_code_hashes: SHA-256 of random 80-bit codes. A used code is removed.
CREATE TABLE user_two_step (
  user_id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  encrypted_secret text NOT NULL,
  confirmed_at timestamptz,
  last_used_step bigint NOT NULL DEFAULT 0,
  recovery_code_hashes text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, user_id) REFERENCES users (business_id, id) ON DELETE CASCADE
);

-- Between the password and the code: the password was right, nobody is signed in yet. Short-lived and single use.
CREATE TABLE sign_in_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at),
  FOREIGN KEY (business_id, user_id) REFERENCES users (business_id, id) ON DELETE CASCADE
);

CREATE INDEX sign_in_challenges_user_idx ON sign_in_challenges (business_id, user_id);
CREATE INDEX sign_in_challenges_expires_at_idx ON sign_in_challenges (expires_at);
