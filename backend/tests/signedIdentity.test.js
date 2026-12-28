import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { readVerifiedCustomerId, signUserId } from '../src/services/identityVerificationService.js'

// Signed customer identity (#217): the website signs the customer id, the chat is verified only with a right signature.

const SECRET_PATH = '/api/business/identity-verification'
let shop
let widgetKey
let secret

beforeAll(prepareTestDatabase)
beforeEach(async () => {
  await clearTestDatabase()
  shop = await createBusinessWithStaff('sign')
  widgetKey = (await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [shop.businessId])).rows[0].widget_key
  secret = null
})
afterAll(closeTestDatabase)

const asPerson = (person, method, path) => request(app)[method](path).set('Cookie', person.cookieHeader)
const makeSecret = async (person = shop.owner) => {
  secret = (await asPerson(person, 'post', `${SECRET_PATH}/secret`)).body.identityVerification.secret
  return secret
}
const startChat = (body = {}) => request(app).post('/api/widget/sessions').send({ widgetKey, ...body })
const sendFirstMessage = async (sessionToken) =>
  request(app).post('/api/widget/messages').set('Authorization', `Bearer ${sessionToken}`).send({ body: 'Where is my order?' })
const readConversations = async () => (await pool.query(
  `SELECT conversations.id, conversations.is_customer_verified, customers.external_id, customers.id AS customer_id, customers.name, customers.email
   FROM conversations JOIN customers ON customers.id = conversations.customer_id ORDER BY conversations.created_at`,
)).rows

describe('the secret', () => {
  it('is made by an owner or an admin, shown once, and only its state is shown afterwards', async () => {
    expect((await asPerson(shop.owner, 'get', SECRET_PATH)).body.identityVerification).toEqual({ isEnabled: false, createdAt: null, rotatedAt: null })
    const made = await asPerson(shop.admin, 'post', `${SECRET_PATH}/secret`)
    expect(made.status).toBe(201)
    expect(made.body.identityVerification.secret).toMatch(/^zis_[A-Za-z0-9_-]{43}$/)
    const state = await asPerson(shop.owner, 'get', SECRET_PATH)
    expect(state.body.identityVerification).toMatchObject({ isEnabled: true, rotatedAt: null })
    expect(JSON.stringify(state.body)).not.toContain(made.body.identityVerification.secret)
  })

  it('is not for agents or visitors', async () => {
    expect((await asPerson(shop.agent, 'post', `${SECRET_PATH}/secret`)).status).toBe(403)
    expect((await asPerson(shop.agent, 'get', SECRET_PATH)).status).toBe(403)
    expect((await asPerson(shop.agent, 'delete', `${SECRET_PATH}/secret`)).status).toBe(403)
    expect((await request(app).post(`${SECRET_PATH}/secret`)).status).toBe(401)
  })

  it('is replaced by a new one, and the old signatures stop working', async () => {
    const oldSecret = await makeSecret()
    const replaced = await asPerson(shop.owner, 'post', `${SECRET_PATH}/secret`)
    expect(replaced.body.identityVerification.secret).not.toBe(oldSecret)
    expect(replaced.body.identityVerification.rotatedAt).not.toBeNull()
    const old = await startChat({ userId: 'u-1', userHash: signUserId({ secret: oldSecret, userId: 'u-1' }) })
    expect(old.body.isIdentityVerified).toBe(false)
    const fresh = await startChat({ userId: 'u-1', userHash: signUserId({ secret: replaced.body.identityVerification.secret, userId: 'u-1' }) })
    expect(fresh.body.isIdentityVerified).toBe(true)
  })

  it('can be removed, and then nothing is verified', async () => {
    await makeSecret()
    expect((await asPerson(shop.owner, 'delete', `${SECRET_PATH}/secret`)).status).toBe(204)
    expect((await asPerson(shop.owner, 'get', SECRET_PATH)).body.identityVerification.isEnabled).toBe(false)
    expect((await startChat({ userId: 'u-1', userHash: signUserId({ secret, userId: 'u-1' }) })).body.isIdentityVerified).toBe(false)
  })

  it('is written to the activity log without the secret', async () => {
    await makeSecret()
    await makeSecret()
    await asPerson(shop.owner, 'delete', `${SECRET_PATH}/secret`)
    const log = (await asPerson(shop.owner, 'get', '/api/audit-log')).body
    expect(log.events.map((event) => event.action).filter((action) => action.includes('identity'))).toEqual([
      'widget.identity_secret_removed', 'widget.identity_secret_rotated', 'widget.identity_secret_created',
    ])
    expect(JSON.stringify(log)).not.toContain('zis_')
  })

  it('is kept per business', async () => {
    const other = await createBusinessWithStaff('othersign')
    await makeSecret()
    expect((await asPerson(other.owner, 'get', SECRET_PATH)).body.identityVerification.isEnabled).toBe(false)
  })
})

describe('starting a chat', () => {
  it('verifies a right signature, and links every chat of that customer id to one customer', async () => {
    await makeSecret()
    const userHash = signUserId({ secret, userId: 'cust-42' })
    const first = await startChat({ userId: 'cust-42', userHash, name: 'Ana', email: 'ana@example.test' })
    expect(first.status).toBe(201)
    expect(first.body.isIdentityVerified).toBe(true)
    await sendFirstMessage(first.body.sessionToken)
    const second = await startChat({ userId: 'cust-42', userHash, name: 'Someone else', email: 'other@example.test' })
    await sendFirstMessage(second.body.sessionToken)
    const rows = await readConversations()
    expect(rows).toHaveLength(2)
    expect(rows.every((row) => row.is_customer_verified && row.external_id === 'cust-42')).toBe(true)
    expect(rows[0].customer_id).toBe(rows[1].customer_id)
    // What is typed next to the id is not signed, so it does not overwrite the known customer.
    expect(rows[0]).toMatchObject({ name: 'Ana', email: 'ana@example.test' })
  })

  it.each([
    ['a forged signature', (userId) => ({ userId, userHash: 'a'.repeat(64) })],
    ['the signature of another customer id', () => ({ userId: 'cust-42', userHash: signUserId({ secret, userId: 'cust-1' }) })],
    ['a signature made with a wrong secret', (userId) => ({ userId, userHash: signUserId({ secret: 'zis_wrong'.padEnd(40, 'x'), userId }) })],
    ['no signature', (userId) => ({ userId })],
    ['a signature that is not hex', (userId) => ({ userId, userHash: 'zz'.repeat(32) })],
    ['a signature without an id', () => ({ userHash: 'a'.repeat(64) })],
  ])('leaves the visitor unverified with %s, and does not link them to the customer', async (_name, build) => {
    await makeSecret()
    const real = await startChat({ userId: 'cust-42', userHash: signUserId({ secret, userId: 'cust-42' }), name: 'Real Customer' })
    await sendFirstMessage(real.body.sessionToken)
    const forged = await startChat({ ...build('cust-42'), name: 'Forger', email: 'forger@example.test' })
    expect(forged.status).toBe(201)
    expect(forged.body.isIdentityVerified).toBe(false)
    await sendFirstMessage(forged.body.sessionToken)
    const rows = await readConversations()
    expect(rows).toHaveLength(2)
    expect(rows[1]).toMatchObject({ is_customer_verified: false, external_id: null, name: 'Forger' })
    expect(rows[1].customer_id).not.toBe(rows[0].customer_id)
    expect(rows[0].name).toBe('Real Customer')
  })

  it('leaves everyone unverified while the business has no secret', async () => {
    const response = await startChat({ userId: 'cust-42', userHash: 'a'.repeat(64) })
    expect(response.status).toBe(201)
    expect(response.body.isIdentityVerified).toBe(false)
  })

  it('refuses an id that is too long', async () => {
    expect((await startChat({ userId: 'x'.repeat(201), userHash: 'a'.repeat(64) })).status).toBe(400)
  })
})

describe('what staff and the AI can rely on', () => {
  it('shows staff whether the customer is verified, and their id only then', async () => {
    await makeSecret()
    const verified = await startChat({ userId: 'cust-42', userHash: signUserId({ secret, userId: 'cust-42' }) })
    await sendFirstMessage(verified.body.sessionToken)
    const anonymous = await startChat({ userId: 'cust-43', userHash: 'b'.repeat(64) })
    await sendFirstMessage(anonymous.body.sessionToken)
    const list = (await asPerson(shop.agent, 'get', '/api/conversations')).body.conversations
    expect(list.map((conversation) => [conversation.isCustomerVerified, conversation.customerExternalId]).sort()).toEqual([
      [false, null], [true, 'cust-42'],
    ])
  })

  it('gives the customer id for customer data only when the conversation is verified', async () => {
    await makeSecret()
    const verified = await startChat({ userId: 'cust-42', userHash: signUserId({ secret, userId: 'cust-42' }) })
    await sendFirstMessage(verified.body.sessionToken)
    const anonymous = await startChat({ userId: 'cust-43', userHash: 'b'.repeat(64) })
    await sendFirstMessage(anonymous.body.sessionToken)
    // A team member can give a customer an id too, which says nothing about who is chatting.
    const rows = await readConversations()
    await pool.query("UPDATE customers SET external_id = 'cust-99' WHERE id = $1", [rows[1].customer_id])
    expect(await readVerifiedCustomerId({ businessId: shop.businessId, conversationId: rows[0].id })).toBe('cust-42')
    expect(await readVerifiedCustomerId({ businessId: shop.businessId, conversationId: rows[1].id })).toBeNull()
    expect(await readVerifiedCustomerId({ businessId: shop.businessId, conversationId: '00000000-0000-4000-8000-000000000000' })).toBeNull()
  })
})
