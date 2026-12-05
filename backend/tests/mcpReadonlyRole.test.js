import { pool } from '../src/db/databasePool.js'
import {
  prepareTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
} from './helpers/databaseTestHelper.js'

// Migration 012: the zenvyro_mcp role may read businesses and business_config_versions, add rows to
// mcp_requests, and touch nothing else. Each check runs inside a transaction as that role (SET LOCAL ROLE)
// and rolls back, so the test database is left as it was.
async function asMcpRole(callback) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SET LOCAL ROLE zenvyro_mcp')
    return await callback(client)
  } finally {
    await client.query('ROLLBACK')
    client.release()
  }
}

// A failed statement aborts the transaction, so each denied statement gets its own transaction.
async function deniedMessage(sql, parameters = []) {
  return asMcpRole(async (client) => {
    try {
      await client.query(sql, parameters)
    } catch (error) {
      return error.message
    }
    return null
  })
}

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
})

afterAll(async () => {
  await closeTestDatabase()
})

describe('zenvyro_mcp read-only role', () => {
  it('cannot log in until a password is set by hand', async () => {
    const result = await pool.query(
      `SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname = 'zenvyro_mcp'`,
    )
    expect(result.rows).toEqual([
      { rolcanlogin: false, rolsuper: false, rolcreatedb: false, rolcreaterole: false },
    ])
  })

  it('can SELECT from businesses and business_config_versions', async () => {
    await pool.query(`INSERT INTO businesses (name, slug, widget_key) VALUES ('Acme Ltd', 'acme-ltd', 'wk_acme')`)
    await asMcpRole(async (client) => {
      const businesses = await client.query('SELECT name FROM businesses')
      expect(businesses.rows).toEqual([{ name: 'Acme Ltd' }])
      const versions = await client.query('SELECT count(*)::int AS total FROM business_config_versions')
      expect(versions.rows[0].total).toBe(0)
    })
  })

  it.each([
    ['INSERT INTO businesses (name, slug, widget_key) VALUES ($1, $1, $1)', ['x']],
    [`UPDATE businesses SET name = 'x'`, []],
    ['DELETE FROM businesses', []],
    ['INSERT INTO business_config_versions (business_id) VALUES (gen_random_uuid())', []],
    [`UPDATE business_config_versions SET version_number = 1`, []],
    ['DELETE FROM business_config_versions', []],
  ])('is denied writing: %s', async (sql, parameters) => {
    expect(await deniedMessage(sql, parameters)).toMatch(/permission denied for table/)
  })

  it.each(['users', 'sessions', 'customers', 'conversations', 'messages', 'business_rules', 'schema_migrations'])(
    'is denied reading %s',
    async (table) => {
      expect(await deniedMessage(`SELECT * FROM ${table}`)).toMatch(/permission denied for table/)
    },
  )

  it('can INSERT into mcp_requests but not read, change or delete it', async () => {
    await asMcpRole(async (client) => {
      await client.query(
        `INSERT INTO mcp_requests (tool, query, ip_hash, result_count) VALUES ('search_businesses', 'acme', 'hash-of-an-ip', 2)`,
      )
    })
    expect(await deniedMessage('SELECT * FROM mcp_requests')).toMatch(/permission denied for table mcp_requests/)
    expect(await deniedMessage(`UPDATE mcp_requests SET query = 'x'`)).toMatch(/permission denied/)
    expect(await deniedMessage('DELETE FROM mcp_requests')).toMatch(/permission denied/)
  })

  it('cannot create tables', async () => {
    expect(await deniedMessage('CREATE TABLE mcp_intruder (id int)')).toMatch(/permission denied/)
  })
})
