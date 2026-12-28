import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase, ownerPool } from './helpers/databaseTestHelper.js'

// Search and filters of the inbox, over every conversation of the business (#223).

beforeAll(prepareTestDatabase)
beforeEach(clearTestDatabase)
afterAll(closeTestDatabase)

async function addConversation(staff, { name, email = null, country = null, messages = ['Hello'], daysAgo = 0, assignedAgentId = null }) {
  const customerId = (
    await pool.query('INSERT INTO customers (business_id, name, email) VALUES ($1, $2, $3) RETURNING id', [staff.businessId, name, email])
  ).rows[0].id
  const conversationId = (
    await pool.query(
      `INSERT INTO conversations (business_id, customer_id, origin_country_name, assigned_agent_id, last_message_at)
       VALUES ($1, $2, $3, $4, now() - make_interval(days => $5)) RETURNING id`,
      [staff.businessId, customerId, country, assignedAgentId, daysAgo],
    )
  ).rows[0].id
  for (const body of messages) {
    await pool.query(
      `INSERT INTO messages (business_id, conversation_id, sender_type, sender_customer_id, body) VALUES ($1, $2, 'customer', $3, $4)`,
      [staff.businessId, conversationId, customerId, body],
    )
  }
  return conversationId
}

const list = (staff, query) => request(app).get('/api/conversations').query(query).set('Cookie', staff.owner.cookieHeader)

async function findNames(staff, query) {
  const response = await list(staff, query)
  expect(response.status).toBe(200)
  return response.body.conversations.map((conversation) => conversation.customerName).sort()
}

describe('search', () => {
  it.each([
    ['part of a name, in any case', 'ILEY', ['Riley Rivera']],
    ['part of an email', 'shop.exam', ['Sam Stone']],
    ['a country, and a message that names it', 'spain', ['Riley Rivera', 'Sam Stone']],
    ['an older message, by the beginnings of its words in any order', 'spa ship', ['Sam Stone']],
    ['a word with accents', 'devolución', ['Noa Neri']],
    ['an order number', 'ORD-2041', ['Noa Neri']],
    ['the signs of a query, as plain text', "don't & | !ship:*", []],
    ['a percent sign, literally', '%%', []],
    ['only signs', '!!', []],
    ['a word that no one wrote', 'pañales', []],
  ])('finds %s', async (_description, search, names) => {
    const staff = await createBusinessWithStaff('search')
    await addConversation(staff, { name: 'Riley Rivera', country: 'Spain' })
    await addConversation(staff, { name: 'Sam Stone', email: 'sam@shop.example', messages: ['Do you ship to Spain?', 'Thanks'] })
    await addConversation(staff, { name: 'Noa Neri', messages: ['Quiero una devolución del pedido ORD-2041'] })
    expect(await findNames(staff, { search })).toEqual(names)
  })

  it("never finds another business's conversations", async () => {
    const staff = await createBusinessWithStaff('mine')
    const other = await createBusinessWithStaff('theirs')
    await addConversation(other, { name: 'Riley Rivera', messages: ['A secret question'] })
    expect(await findNames(staff, { search: 'secret' })).toEqual([])
    expect(await findNames(staff, { search: 'Riley' })).toEqual([])
    expect(await findNames(other, { search: 'secret' })).toEqual(['Riley Rivera'])
  })

  it('goes through all pages without repeating or missing one', async () => {
    const staff = await createBusinessWithStaff('pages')
    for (let number = 1; number <= 5; number += 1) {
      await addConversation(staff, { name: `Customer ${number}`, messages: ['refund please'], daysAgo: number })
      await addConversation(staff, { name: `Someone ${number}`, daysAgo: number })
    }
    const names = []
    let cursor
    do {
      const { body } = await list(staff, { search: 'refund', limit: 2, ...(cursor ? { cursor } : {}) })
      names.push(...body.conversations.map((conversation) => conversation.customerName))
      cursor = body.nextCursor
    } while (cursor)
    expect(names).toEqual(['Customer 1', 'Customer 2', 'Customer 3', 'Customer 4', 'Customer 5'])
  })

  // The app searches through search_message_conversation_ids, which runs as the database owner (migration 058), so
  // this explains its query as the owner.
  it('uses the search index', async () => {
    const client = await ownerPool.connect()
    try {
      await client.query('BEGIN')
      await client.query('SET LOCAL enable_seqscan = off')
      const plan = await client.query(
        `EXPLAIN SELECT conversation_id FROM messages
         WHERE business_id = gen_random_uuid() AND to_tsvector('simple', messages.body) @@ to_tsquery('simple', $1)`,
        ["'refund':*"],
      )
      expect(JSON.stringify(plan.rows)).toContain('messages_search_idx')
    } finally {
      await client.query('ROLLBACK')
      client.release()
    }
  })
})

describe('filters', () => {
  it('filters by label, assignee and date, together with the search', async () => {
    const staff = await createBusinessWithStaff('filters')
    const today = await addConversation(staff, { name: 'Today', messages: ['refund'], assignedAgentId: staff.agent.userId })
    const lastWeek = await addConversation(staff, { name: 'Last week', messages: ['refund'], daysAgo: 7 })
    await addConversation(staff, { name: 'Last month', messages: ['refund'], daysAgo: 30 })
    const labelId = (
      await pool.query(`INSERT INTO labels (business_id, name, color_hex) VALUES ($1, 'VIP', '#112233') RETURNING id`, [staff.businessId])
    ).rows[0].id
    for (const conversationId of [today, lastWeek]) {
      await pool.query('INSERT INTO conversation_labels (business_id, conversation_id, label_id) VALUES ($1, $2, $3)', [
        staff.businessId, conversationId, labelId,
      ])
    }
    const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString()

    expect(await findNames(staff, { labelId })).toEqual(['Last week', 'Today'])
    expect(await findNames(staff, { assignedAgentId: staff.agent.userId })).toEqual(['Today'])
    expect(await findNames(staff, { activeFrom: daysAgo(8) })).toEqual(['Last week', 'Today'])
    expect(await findNames(staff, { activeFrom: daysAgo(8), activeTo: daysAgo(6) })).toEqual(['Last week'])
    expect(await findNames(staff, { search: 'refund', labelId, activeTo: daysAgo(1) })).toEqual(['Last week'])
  })

  it.each([
    { search: 'x' },
    { search: 'x'.repeat(101) },
    { labelId: 'vip' },
    { assignedAgentId: 'me' },
    { activeFrom: '15/03/2027' },
    { activeTo: '2027-13-45T00:00:00Z' },
  ])('refuses %j', async (query) => {
    const staff = await createBusinessWithStaff('refused')
    expect((await list(staff, query)).status).toBe(400)
  })
})
