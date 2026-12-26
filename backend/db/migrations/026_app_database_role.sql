-- Issue #168: the API and the worker stop connecting as the Postgres superuser.
--
--   zenvyro_app   reads and writes rows, and nothing else: it cannot create, change, empty (TRUNCATE) or drop
--                 tables, switch off triggers, create roles or read server files.
--
-- Migrations keep running as the owner (POSTGRES_USER). The role is created NOLOGIN, so no password lives in the
-- repository: the migration runner gives it APP_DATABASE_PASSWORD on every run.
-- Roles belong to the whole Postgres server, so a second database on it reuses the role and only needs the grants.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'zenvyro_app') THEN
    CREATE ROLE zenvyro_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO zenvyro_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO zenvyro_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO zenvyro_app;
-- The migration history and the MCP server's request log are not the app's business.
REVOKE ALL ON schema_migrations, mcp_requests FROM zenvyro_app;

-- Tables and sequences that later migrations create, as this same owner, get the same grants by themselves.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO zenvyro_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO zenvyro_app;
