-- Issue #240: keys for the public API of a workspace, and webhooks that tell its systems about conversations.

-- Only the hash of a key is kept. key_start is its first characters, so people can tell their keys apart.
CREATE TABLE api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  key_hash text NOT NULL UNIQUE CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  key_start text NOT NULL,
  scopes text[] NOT NULL CHECK (cardinality(scopes) > 0 AND scopes <@ ARRAY['conversations:read', 'customers:read']),
  created_by_user_id uuid,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, created_by_user_id) REFERENCES users (business_id, id) ON DELETE SET NULL (created_by_user_id)
);
CREATE INDEX api_keys_business_idx ON api_keys (business_id, created_at);

-- The signing secret is encrypted: it must be read again for each delivery, so a hash is not enough.
CREATE TABLE webhook_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  url text NOT NULL CHECK (char_length(url) <= 500 AND url LIKE 'https://%'),
  events text[] NOT NULL CHECK (cardinality(events) > 0
    AND events <@ ARRAY['conversation.created', 'conversation.escalated', 'conversation.resolved']),
  encrypted_secret text NOT NULL,
  is_enabled boolean NOT NULL DEFAULT true,
  -- Deliveries given up in a row. The endpoint is switched off when there are too many.
  failure_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id)
);

-- One event for one endpoint. data holds ids and states only, never a name, an email or a message.
CREATE TABLE webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  endpoint_id uuid NOT NULL,
  event_type text NOT NULL,
  data jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'failed')),
  attempt_count integer NOT NULL DEFAULT 0,
  response_status integer,
  error_code text,
  last_attempt_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, endpoint_id) REFERENCES webhook_endpoints (business_id, id) ON DELETE CASCADE
);
CREATE INDEX webhook_deliveries_endpoint_idx ON webhook_deliveries (business_id, endpoint_id, created_at DESC, id DESC);
CREATE INDEX webhook_deliveries_created_idx ON webhook_deliveries (created_at);
