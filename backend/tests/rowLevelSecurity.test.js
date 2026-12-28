import express from 'express'
import request from 'supertest'
import { pool } from '../src/db/databasePool.js'
import { runInTransaction } from '../src/db/runInTransaction.js'
import { currentBusinessId, runAcrossBusinesses, runForBusiness } from '../src/db/tenantContext.js'
import { requireApiKeyMiddleware } from '../src/middleware/requireApiKeyMiddleware.js'
import { createApiKey } from '../src/services/apiKeysService.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase, ownerPool } from './helpers/databaseTestHelper.js'

// Row-level security (#243, migration 058). The queries here have no business filter on purpose: the database has to
// hide the other business by itself.

async function createTenant(name) {
  const business = await pool.query('INSERT INTO businesses (name, slug, widget_key) VALUES ($1, $2, $3) RETURNING id', [
    name,
    `${name}-rls`,
    `wk_${name}_rls`,
  ])
  const businessId = business.rows[0].id
  const user = await pool.query(
    `INSERT INTO users (business_id, name, email, password_hash, role)
     VALUES ($1, 'Owner', $2, 'placeholder-hash-not-for-login', 'owner') RETURNING id`,
    [businessId, `${name}@rls-test.invalid`],
  )
  const customer = await pool.query(`INSERT INTO customers (business_id, name) VALUES ($1, 'Buyer') RETURNING id`, [businessId])
  const conversation = await pool.query(
    'INSERT INTO conversations (business_id, customer_id, last_message_at) VALUES ($1, $2, now()) RETURNING id',
    [businessId, customer.rows[0].id],
  )
  await pool.query(`INSERT INTO messages (business_id, conversation_id, sender_type, body) VALUES ($1, $2, 'customer', 'Where is my parcel')`, [
    businessId,
    conversation.rows[0].id,
  ])
  return { businessId, userId: user.rows[0].id, customerId: customer.rows[0].id, conversationId: conversation.rows[0].id }
}

const TABLES_WITH_ROWS = ['users', 'customers', 'conversations', 'messages']
const businessIdsIn = async (table, executor = pool) =>
  (await executor.query(`SELECT DISTINCT ${table === 'businesses' ? 'id' : 'business_id'} AS id FROM ${table}`)).rows.map((row) => row.id)
const searchMessages = async (businessId) =>
  (await pool.query('SELECT search_message_conversation_ids($1, $2) AS id', [businessId, 'parcel'])).rows.map((row) => row.id)

let alpha
let beta

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
  alpha = await createTenant('alpha')
  beta = await createTenant('beta')
})

afterAll(async () => {
  await closeTestDatabase()
})

describe('row-level security', () => {
  it('covers every table that holds a business’s data', async () => {
    const result = await ownerPool.query(
      `SELECT tables.tablename
       FROM pg_tables AS tables
       JOIN information_schema.columns AS columns
         ON columns.table_schema = 'public' AND columns.table_name = tables.tablename AND columns.column_name = 'business_id'
       WHERE tables.schemaname = 'public'
         AND (NOT tables.rowsecurity
              OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = tables.tablename))`,
    )
    // A new table with business_id needs ENABLE ROW LEVEL SECURITY and a tenant_isolation policy in its migration.
    expect(result.rows).toEqual([])
  })

  it.each(['businesses', ...TABLES_WITH_ROWS])('shows one business only its own rows of %s', async (table) => {
    await runForBusiness(alpha.businessId, async () => {
      expect(await businessIdsIn(table)).toEqual([alpha.businessId])
    })
  })

  it('returns nothing when one business asks for another’s row by id', async () => {
    await runForBusiness(alpha.businessId, async () => {
      const result = await pool.query('SELECT * FROM conversations WHERE id = $1', [beta.conversationId])
      expect(result.rows).toEqual([])
    })
  })

  it('refuses writes to another business', async () => {
    await runForBusiness(alpha.businessId, async () => {
      expect((await pool.query(`UPDATE customers SET name = 'Changed'`)).rowCount).toBe(1)
      expect((await pool.query('DELETE FROM messages WHERE business_id = $1', [beta.businessId])).rowCount).toBe(0)
      await expect(pool.query(`INSERT INTO customers (business_id, name) VALUES ($1, 'Intruder')`, [beta.businessId])).rejects.toThrow(
        /row-level security/,
      )
    })
    const names = await ownerPool.query('SELECT name FROM customers WHERE business_id = $1', [beta.businessId])
    expect(names.rows).toEqual([{ name: 'Buyer' }])
  })

  it('holds inside a transaction', async () => {
    await runForBusiness(beta.businessId, () =>
      runInTransaction(async (client) => {
        expect(await businessIdsIn('messages', client)).toEqual([beta.businessId])
      }),
    )
  })

  it('does not leave a business on a connection that is used again', async () => {
    await runForBusiness(alpha.businessId, () => businessIdsIn('customers'))
    for (const tenant of [beta, alpha, beta]) {
      await runForBusiness(tenant.businessId, async () => {
        expect(await businessIdsIn('customers')).toEqual([tenant.businessId])
      })
    }
    expect((await businessIdsIn('customers')).sort()).toEqual([alpha.businessId, beta.businessId].sort())
  })

  it('keeps businesses apart when their queries wait for the same connections', async () => {
    const tenants = Array.from({ length: 40 }, (_value, index) => (index % 2 ? alpha : beta))
    const seen = await Promise.all(tenants.map((tenant) => runForBusiness(tenant.businessId, () => businessIdsIn('messages'))))
    expect(seen).toEqual(tenants.map((tenant) => [tenant.businessId]))
  })

  it('can look across businesses when asked to', async () => {
    await runForBusiness(alpha.businessId, async () => {
      expect(await runAcrossBusinesses(() => businessIdsIn('users'))).toHaveLength(2)
      expect(await businessIdsIn('users')).toEqual([alpha.businessId])
    })
  })

  it('searches messages of the business it works for, and of no other', async () => {
    await runForBusiness(alpha.businessId, async () => {
      expect(await searchMessages(alpha.businessId)).toEqual([alpha.conversationId])
      expect(await searchMessages(beta.businessId)).toEqual([])
    })
  })

  it('is on for the rest of a request once the caller is known', async () => {
    const { key } = await createApiKey({ businessId: alpha.businessId, user: { id: alpha.userId }, name: 'Test', scopes: ['customers:read'] })
    const app = express()
    app.get('/seen', requireApiKeyMiddleware, async (_request, response) => {
      response.json({ businessId: currentBusinessId(), customers: await businessIdsIn('customers') })
    })
    const answer = await request(app).get('/seen').set('Authorization', `Bearer ${key}`)
    expect(answer.body).toEqual({ businessId: alpha.businessId, customers: [alpha.businessId] })
  })
})
