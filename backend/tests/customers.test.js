import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals'
import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'

// #231: the customer list and one customer, for every staff role.

beforeAll(prepareTestDatabase)
beforeEach(clearTestDatabase)
afterAll(closeTestDatabase)

const get = (staff, path) => request(app).get(`/api/customers${path}`).set('Cookie', staff.cookieHeader)

// Customers are created minutes apart, the last one the newest.
async function insertCustomers(businessId, customers) {
  const ids = []
  for (const [index, { name, email = null }] of customers.entries()) {
    const result = await pool.query(
      `INSERT INTO customers (business_id, name, email, created_at)
       VALUES ($1, $2, $3, '2027-03-15T10:00:00Z'::timestamptz + $4 * interval '1 minute') RETURNING id`,
      [businessId, name, email, index],
    )
    ids.push(result.rows[0].id)
  }
  return ids
}
const insertConversation = (businessId, customerId, lastMessageAt) =>
  pool.query('INSERT INTO conversations (business_id, customer_id, last_message_at) VALUES ($1, $2, $3)', [businessId, customerId, lastMessageAt])

describe('customers (#231)', () => {
  it('lists the newest first in pages, with their conversations counted', async () => {
    const { agent, businessId } = await createBusinessWithStaff('customers-list')
    const [ada, , cleo] = await insertCustomers(businessId, [{ name: 'Ada', email: 'ada@shop.test' }, { name: 'Ben' }, { name: 'Cleo' }])
    await insertConversation(businessId, ada, '2027-03-16T09:00:00Z')
    await insertConversation(businessId, ada, '2027-03-17T09:00:00Z')

    const first = await get(agent, '?limit=2')
    expect(first.status).toBe(200)
    expect(first.body.customers.map((customer) => customer.name)).toEqual(['Cleo', 'Ben'])
    expect(first.body.customers[0]).toEqual({
      id: cleo, name: 'Cleo', email: null, isBlocked: false, conversationCount: 0, lastConversationAt: null, createdAt: '2027-03-15T10:02:00.000Z',
    })
    const second = await get(agent, `?limit=2&cursor=${first.body.nextCursor}`)
    expect(second.body).toEqual({
      customers: [expect.objectContaining({ name: 'Ada', conversationCount: 2, lastConversationAt: '2027-03-17T09:00:00.000Z' })],
      nextCursor: null,
    })
  })

  it('searches the name and the email, and takes % and _ as they are', async () => {
    const { agent, businessId } = await createBusinessWithStaff('customers-search')
    await insertCustomers(businessId, [{ name: 'Ada', email: 'ada@shop.test' }, { name: 'Ben 100%' }, { name: 'Cleo', email: 'cl_eo@shop.test' }])
    const names = async (search) =>
      (await get(agent, `?search=${encodeURIComponent(search)}`)).body.customers.map((customer) => customer.name)
    expect(await names('ADA')).toEqual(['Ada'])
    expect(await names('shop.test')).toEqual(['Cleo', 'Ada'])
    expect(await names('0%')).toEqual(['Ben 100%'])
    expect(await names('l_e')).toEqual(['Cleo'])
    expect(await names('nobody')).toEqual([])
  })

  it('shows one customer, blocked or not', async () => {
    const { owner, agent, businessId } = await createBusinessWithStaff('customers-one')
    const [ada] = await insertCustomers(businessId, [{ name: 'Ada', email: 'ada@shop.test' }])
    await request(app).put(`/api/customers/${ada}/block`).set('Cookie', owner.cookieHeader)
    const response = await get(agent, `/${ada}`)
    expect(response.status).toBe(200)
    expect(response.body.customer).toMatchObject({ id: ada, name: 'Ada', email: 'ada@shop.test', isBlocked: true, conversationCount: 0 })
  })

  it('never shows the customers of another business, and refuses bad values', async () => {
    const { agent } = await createBusinessWithStaff('customers-mine')
    const other = await createBusinessWithStaff('customers-theirs')
    const [foreign] = await insertCustomers(other.businessId, [{ name: 'Foreign' }])
    expect((await get(agent, '')).body.customers).toEqual([])
    expect((await get(agent, `/${foreign}`)).status).toBe(404)
    expect((await get(agent, `/${randomUUID()}`)).status).toBe(404)
    for (const query of ['?search=x', '?limit=0', '?cursor=nonsense', '?search=ab&search=cd']) {
      expect((await get(agent, query)).status).toBe(400)
    }
    expect((await request(app).get('/api/customers')).status).toBe(401)
  })

  it('keeps export, block and delete for managers', async () => {
    const { agent, businessId } = await createBusinessWithStaff('customers-roles')
    const [ada] = await insertCustomers(businessId, [{ name: 'Ada' }])
    const send = (method, path) => request(app)[method](`/api/customers/${ada}${path}`).set('Cookie', agent.cookieHeader)
    expect((await send('post', '/export')).status).toBe(403)
    expect((await send('put', '/block')).status).toBe(403)
    expect((await send('delete', '/block')).status).toBe(403)
    expect((await send('delete', '').send({ customerName: 'Ada' })).status).toBe(403)
  })
})
