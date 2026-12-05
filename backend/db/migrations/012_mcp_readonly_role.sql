-- Read-only database access for the Zenvyro MCP server (docs/mcp/README.md, issue #116).
--
--   zenvyro_mcp   a separate Postgres role for the MCP server. It can SELECT from businesses and
--                 business_config_versions, INSERT into mcp_requests, and nothing else.
--   mcp_requests  one row per remote MCP request: time, tool, query, caller IP, result count.
--                 It holds no business data, so it has no business_id (see tests/tenantIsolation.test.js).
--
-- The role is created NOLOGIN, so no password lives in the repository. Give it one by hand, once per
-- database (the password is the one you put in the MCP server's database URL):
--   ALTER ROLE zenvyro_mcp WITH LOGIN PASSWORD '<value from your secret store>';
-- Roles belong to the whole Postgres server, not to one database, so a second database on the same
-- server reuses the role and only needs the grants below.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'zenvyro_mcp') THEN
    CREATE ROLE zenvyro_mcp NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;

CREATE TABLE mcp_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_at timestamptz NOT NULL DEFAULT now(),
  tool text NOT NULL,
  query text NOT NULL,
  ip text NOT NULL,
  result_count integer NOT NULL CHECK (result_count >= 0)
);
CREATE INDEX mcp_requests_requested_at_idx ON mcp_requests (requested_at);

GRANT USAGE ON SCHEMA public TO zenvyro_mcp;
GRANT SELECT ON businesses, business_config_versions TO zenvyro_mcp;
GRANT INSERT ON mcp_requests TO zenvyro_mcp;
