-- Issue #218: the connection of a business to its online shop, so staff see a verified customer's orders and the AI can
-- answer about them. One row per business and provider. The access token is stored encrypted (AES-256-GCM, key from
-- the environment), never in plain text, and is never sent back to the browser.
CREATE TABLE business_integrations (
  business_id uuid NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('shopify')),
  shop_domain text NOT NULL CHECK (char_length(shop_domain) BETWEEN 4 AND 255),
  encrypted_token text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, provider)
);
