import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { signUserId } from '../src/services/identityVerificationService.js'
import { setEcommerceProviderForTests } from '../src/integrations/ecommerce/providerRegistry.js'
import { EcommerceProviderError } from '../src/integrations/ecommerce/ecommerceProvider.js'
import { normalizeShopDomain } from '../src/integrations/ecommerce/shopifyAdapter.js'
import { buildReplyPromptMessages } from '../src/autopilot/buildReplyPrompt.js'

// The shop connection and the orders of a verified customer (#218).
const SHOP_PATH = '/api/business/integrations/ecommerce'
const TOKEN = 'shpat_test_token_0123456789'
const ORDER = {
  id: '1', name: '#1001', placedAt: '2026-12-01T10:00:00Z', status: 'open', paymentStatus: 'paid', fulfillmentStatus: 'fulfilled',
  total: { amount: '25.00', currency: 'EUR' }, items: [{ title: 'Mug', quantity: 1 }], tracking: [],
}

let shop
let calls
let behaviour

beforeAll(prepareTestDatabase)
beforeEach(async () => {
  await clearTestDatabase()
  shop = await createBusinessWithStaff('shopx')
  calls = []
  behaviour = { check: async () => {}, orders: async () => [ORDER] }
  setEcommerceProviderForTests('shopify', {
    name: 'shopify',
    normalizeShopDomain,
    checkConnection: async (input) => { calls.push({ type: 'check', ...input }); return behaviour.check(input) },
    listCustomerOrders: async (input) => { calls.push({ type: 'orders', ...input }); return behaviour.orders(input) },
  })
})
afterAll(async () => {
  setEcommerceProviderForTests('shopify', null)
  await closeTestDatabase()
})

const asPerson = (person, method, path) => request(app)[method](path).set('Cookie', person.cookieHeader)
const connect = (person = shop.owner, body = { shopDomain: 'my-shop.myshopify.com', token: TOKEN }) => asPerson(person, 'put', SHOP_PATH).send(body)

async function makeVerifiedConversation(userId = '4242') {
  const secret = (await asPerson(shop.owner, 'post', '/api/business/identity-verification/secret')).body.identityVerification.secret
  const widgetKey = (await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [shop.businessId])).rows[0].widget_key
  const started = await request(app).post('/api/widget/sessions').send({ widgetKey, userId, userHash: signUserId({ secret, userId }) })
  await request(app).post('/api/widget/messages').set('Authorization', `Bearer ${started.body.sessionToken}`).send({ body: 'Where is my order?' })
  return (await pool.query('SELECT id FROM conversations WHERE business_id = $1', [shop.businessId])).rows[0].id
}

async function makeUnverifiedConversation() {
  const widgetKey = (await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [shop.businessId])).rows[0].widget_key
  const started = await request(app).post('/api/widget/sessions').send({ widgetKey, name: 'Visitor', email: 'v@example.test' })
  await request(app).post('/api/widget/messages').set('Authorization', `Bearer ${started.body.sessionToken}`).send({ body: 'Where is order 4242?' })
  return (await pool.query('SELECT id FROM conversations WHERE business_id = $1', [shop.businessId])).rows[0].id
}

describe('connecting the shop', () => {
  it('starts not connected', async () => {
    expect((await asPerson(shop.owner, 'get', SHOP_PATH)).body.shop).toMatchObject({ isConnected: false, isAvailable: true })
  })

  it('checks the token, stores it encrypted and never returns it', async () => {
    const result = await connect()
    expect(result.status).toBe(200)
    expect(result.body.shop).toMatchObject({ isConnected: true, provider: 'shopify', shopDomain: 'my-shop.myshopify.com' })
    expect(JSON.stringify(result.body)).not.toContain(TOKEN)
    expect(JSON.stringify((await asPerson(shop.owner, 'get', SHOP_PATH)).body)).not.toContain(TOKEN)
    expect(calls).toEqual([expect.objectContaining({ type: 'check', token: TOKEN })])
    const stored = (await pool.query('SELECT encrypted_token FROM business_integrations')).rows[0].encrypted_token
    expect(stored).not.toContain(TOKEN)
    expect(stored.startsWith('v1.')).toBe(true)
  })

  it('cleans the address, and refuses one that is not a shop of the provider', async () => {
    expect((await connect(shop.owner, { shopDomain: 'https://My-Shop.myshopify.com/admin', token: TOKEN })).body.shop.shopDomain).toBe('my-shop.myshopify.com')
    expect((await connect(shop.owner, { shopDomain: 'evil.example.com', token: TOKEN })).status).toBe(400)
    expect((await connect(shop.owner, { shopDomain: 'my-shop.myshopify.com', token: 'short' })).status).toBe(400)
  })

  it('does not save a token the shop refuses', async () => {
    behaviour.check = async () => { throw new EcommerceProviderError('invalid_token', 'no') }
    const result = await connect()
    expect(result.status).toBe(400)
    expect(result.body.error).toMatch(/refused/)
    expect((await pool.query('SELECT 1 FROM business_integrations')).rowCount).toBe(0)
  })

  it('is for owners and admins only, and for a signed-in person', async () => {
    expect((await connect(shop.agent)).status).toBe(403)
    expect((await asPerson(shop.agent, 'get', SHOP_PATH)).status).toBe(403)
    expect((await connect(shop.admin)).status).toBe(200)
    expect((await request(app).get(SHOP_PATH)).status).toBe(401)
  })

  it('replaces the connection, disconnects, and writes both to the activity log without the token', async () => {
    await connect()
    await connect(shop.owner, { shopDomain: 'other-shop.myshopify.com', token: `${TOKEN}_2` })
    expect((await asPerson(shop.owner, 'delete', SHOP_PATH)).status).toBe(204)
    expect((await asPerson(shop.owner, 'get', SHOP_PATH)).body.shop.isConnected).toBe(false)
    const log = (await asPerson(shop.owner, 'get', '/api/audit-log')).body
    expect(log.events.map((event) => event.action).filter((action) => action.startsWith('integration.'))).toEqual([
      'integration.shop_disconnected', 'integration.shop_updated', 'integration.shop_connected',
    ])
    expect(JSON.stringify(log)).not.toContain('shpat')
  })

  it('is kept per business', async () => {
    const other = await createBusinessWithStaff('shopy')
    await connect()
    expect((await asPerson(other.owner, 'get', SHOP_PATH)).body.shop.isConnected).toBe(false)
  })
})

describe('orders in the inbox', () => {
  it('shows the orders of a verified customer, asked for by the signed customer id', async () => {
    await connect()
    const conversationId = await makeVerifiedConversation('4242')
    const result = await asPerson(shop.agent, 'get', `/api/conversations/${conversationId}/orders`)
    expect(result.status).toBe(200)
    expect(result.body.orders).toMatchObject({ state: 'ok', orders: [ORDER] })
    expect(calls.at(-1)).toMatchObject({ type: 'orders', customerId: '4242', token: TOKEN, shopDomain: 'my-shop.myshopify.com' })
  })

  it('shows nothing for a visitor who is not verified, and does not call the shop', async () => {
    await connect()
    const conversationId = await makeUnverifiedConversation()
    calls = []
    expect((await asPerson(shop.agent, 'get', `/api/conversations/${conversationId}/orders`)).body.orders).toEqual({ state: 'not_verified', orders: [] })
    expect(calls).toEqual([])
  })

  it('says so when no shop is connected', async () => {
    const conversationId = await makeVerifiedConversation()
    expect((await asPerson(shop.agent, 'get', `/api/conversations/${conversationId}/orders`)).body.orders.state).toBe('not_connected')
  })

  it('shows "unavailable" and no error when the shop is down', async () => {
    await connect()
    const conversationId = await makeVerifiedConversation()
    behaviour.orders = async () => { throw new EcommerceProviderError('unavailable', 'down') }
    const result = await asPerson(shop.agent, 'get', `/api/conversations/${conversationId}/orders`)
    expect(result.status).toBe(200)
    expect(result.body.orders).toEqual({ state: 'unavailable', orders: [] })
  })

  it('does not show the orders of another business conversation', async () => {
    await connect()
    const conversationId = await makeVerifiedConversation()
    const other = await createBusinessWithStaff('shopz')
    expect((await asPerson(other.agent, 'get', `/api/conversations/${conversationId}/orders`)).status).toBe(404)
    expect((await request(app).get(`/api/conversations/${conversationId}/orders`)).status).toBe(401)
  })
})

describe('orders for the AI', () => {
  const snapshot = { settings: {}, rules: [] }
  const userContent = (messages) => JSON.parse(messages.find((message) => message.role === 'user').content)

  it('puts customerOrders in the prompt only when there are some', () => {
    const base = { businessName: 'Shop', configSnapshot: snapshot, articles: [], messageRows: [] }
    expect(userContent(buildReplyPromptMessages(base)).customerOrders).toBeUndefined()
    expect(userContent(buildReplyPromptMessages({ ...base, customerOrders: [ORDER] })).customerOrders).toEqual([ORDER])
  })
})
