import { pool } from '../src/db/databasePool.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase, ownerPool } from './helpers/databaseTestHelper.js'

// Migration 026 (#168): the app connects as zenvyro_app, which may read and write rows and nothing else.
// The whole suite runs with these rights (tests/helpers/testEnvironment.js).

const TABLES_HIDDEN_FROM_THE_APP = ['mcp_requests', 'schema_migrations']
const ROW_PRIVILEGES = ['SELECT', 'INSERT', 'UPDATE', 'DELETE']

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
})

afterAll(async () => {
  await closeTestDatabase()
})

describe('zenvyro_app role', () => {
  it('is the role the app uses, and has no server-wide rights', async () => {
    const result = await pool.query(
      `SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
       FROM pg_roles WHERE rolname = current_user`,
    )
    expect(result.rows).toEqual([
      {
        rolname: 'zenvyro_app',
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
        rolbypassrls: false,
      },
    ])
  })

  it('may read and write the rows of every table except the two that are not its business', async () => {
    const result = await ownerPool.query(
      `SELECT tablename,
              (SELECT array_agg(privilege ORDER BY position)
               FROM unnest($1::text[]) WITH ORDINALITY AS wanted(privilege, position)
               WHERE has_table_privilege('zenvyro_app', format('public.%I', tablename), privilege)) AS privileges
       FROM pg_tables WHERE schemaname = 'public'`,
      [ROW_PRIVILEGES],
    )
    expect(result.rows.length).toBeGreaterThan(20)
    for (const { tablename, privileges } of result.rows) {
      const expected = TABLES_HIDDEN_FROM_THE_APP.includes(tablename) ? null : ROW_PRIVILEGES
      expect({ tablename, privileges }).toEqual({ tablename, privileges: expected })
    }
  })

  it('gets the same rights on a table a later migration creates', async () => {
    const client = await ownerPool.connect()
    try {
      await client.query('BEGIN')
      await client.query('CREATE TABLE future_table (id integer PRIMARY KEY)')
      await client.query('SET LOCAL ROLE zenvyro_app')
      await client.query('INSERT INTO future_table (id) VALUES (1)')
      const result = await client.query('SELECT id FROM future_table')
      expect(result.rows).toEqual([{ id: 1 }])
    } finally {
      await client.query('ROLLBACK')
      client.release()
    }
  })

  it.each([
    ['create a table', 'CREATE TABLE intruder (id integer)', /permission denied for schema public/],
    ['change a table', 'ALTER TABLE users ADD COLUMN intruder text', /must be owner of table users/],
    ['drop a table', 'DROP TABLE users', /must be owner of table users/],
    ['empty a table', 'TRUNCATE users CASCADE', /permission denied for table/],
    ['switch off an audit trigger', 'ALTER TABLE conversation_events DISABLE TRIGGER ALL', /must be owner of table/],
    ['create a role', 'CREATE ROLE intruder SUPERUSER', /permission denied to create role/],
    ['run a program on the server', `COPY users TO PROGRAM 'cat'`, /permission denied/],
    ['read a file on the server', `SELECT pg_read_file('/etc/passwd')`, /permission denied/],
    ['read password hashes', 'SELECT * FROM pg_authid', /permission denied for table pg_authid/],
    ['read the migration history', 'SELECT * FROM schema_migrations', /permission denied for table schema_migrations/],
    ['read the MCP request log', 'SELECT * FROM mcp_requests', /permission denied for table mcp_requests/],
  ])('cannot %s', async (_label, sql, expectedMessage) => {
    await expect(pool.query(sql)).rejects.toThrow(expectedMessage)
  })
})
