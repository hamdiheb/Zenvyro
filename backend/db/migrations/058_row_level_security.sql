-- Issue #243: a second wall between businesses. When the app says which business it works for (app.business_id),
-- the app's role sees and writes only that business's rows, also in a query that forgot its own filter.
-- While it says nothing (signing in, finding an API key, cleanup jobs), the app behaves as before, so the version
-- that is live now keeps working. See docs/adr/0009-row-level-security.md.
-- The database owner is not restricted: migrations, backups and tests that set things up see everything.

CREATE FUNCTION current_business_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.business_id', true), '')::uuid $$;

-- Every table with a business_id. The sub-selects make Postgres read the setting once per query, not once per row.
DO $$
DECLARE
  tenant_table record;
  is_own_row text;
BEGIN
  FOR tenant_table IN
    SELECT columns.table_name, columns.is_nullable
    FROM information_schema.columns AS columns
    JOIN information_schema.tables AS tables USING (table_schema, table_name)
    WHERE columns.table_schema = 'public' AND columns.column_name = 'business_id' AND tables.table_type = 'BASE TABLE'
  LOOP
    is_own_row := '(SELECT current_business_id()) IS NULL OR business_id = (SELECT current_business_id())';
    -- Platform jobs belong to no business, and a business's request may queue one.
    IF tenant_table.is_nullable = 'YES' THEN
      is_own_row := 'business_id IS NULL OR ' || is_own_row;
    END IF;
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tenant_table.table_name);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (%s)', tenant_table.table_name, is_own_row);
  END LOOP;
END
$$;

ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON businesses
  USING ((SELECT current_business_id()) IS NULL OR id = (SELECT current_business_id()));

-- The MCP server's role (012) reads two tables and never names a business, so the rules above let it read as before.

-- With row-level security, Postgres may not use an index for an operator that could leak a hidden row, and the text
-- search operator is one. This function does the message search as the owner, so it keeps messages_search_idx
-- (035), and holds the same rule itself.
CREATE FUNCTION search_message_conversation_ids(searched_business_id uuid, search_query text) RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT conversation_id FROM messages
    WHERE business_id = searched_business_id
      AND (current_business_id() IS NULL OR searched_business_id = current_business_id())
      AND to_tsvector('simple', body) @@ to_tsquery('simple', search_query)
  $$;

REVOKE ALL ON FUNCTION search_message_conversation_ids(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION search_message_conversation_ids(uuid, text) TO zenvyro_app;
