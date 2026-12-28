-- Issue #217: signed customer identity. A business can give its website a secret. The website's server signs the id of
-- the signed-in customer with it (HMAC-SHA256, hex), and the widget sends id and signature when it starts a chat.
-- A valid signature makes the chat "verified": it is linked to one customer by that id. Anything else is a plain,
-- unverified visitor, whatever name, email or id was typed.
CREATE TABLE business_identity_secrets (
  business_id uuid PRIMARY KEY REFERENCES businesses (id) ON DELETE CASCADE,
  secret text NOT NULL CHECK (char_length(secret) BETWEEN 32 AND 128),
  created_at timestamptz NOT NULL DEFAULT now(),
  rotated_at timestamptz
);

-- The id the signature covered, only on verified sessions.
ALTER TABLE widget_sessions
  ADD COLUMN external_user_id text CHECK (char_length(external_user_id) BETWEEN 1 AND 200),
  ADD COLUMN is_identity_verified boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT widget_sessions_verified_has_id_check CHECK (NOT is_identity_verified OR external_user_id IS NOT NULL);

-- Whether this conversation's customer was verified when it started. Customer data (orders, account) is used only then.
ALTER TABLE conversations ADD COLUMN is_customer_verified boolean NOT NULL DEFAULT false;
