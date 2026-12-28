import { createHmac } from 'node:crypto'
import request from 'supertest'
import { pool } from '../src/db/databasePool.js'
import { toJob } from '../src/jobs/jobQueue.js'
import {
  createWebhookDeliveryQueue,
  WEBHOOK_MAXIMUM_ATTEMPTS,
  WEBHOOK_MAXIMUM_FAILURES,
} from '../src/jobs/webhookDeliveryJob.js'
import { WEBHOOK_DELIVERY_QUEUE_NAME } from '../src/jobs/queueNames.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { app } from './helpers/testApp.js'
import { startVisitorConversation } from './helpers/widgetTestHelper.js'

// API keys, the public API and webhooks (#240).

const URL_TEXT = 'https://shop.example/zenvyro?token=private'
const ALL_EVENTS = ['conversation.created', 'conversation.escalated', 'conversation.resolved']
let shop

beforeAll(prepareTestDatabase)
beforeEach(async () => {
  await clearTestDatabase()
  shop = await createBusinessWithStaff('integrations')
  await pool.query('UPDATE users SET email_verified_at = now()')
})
afterAll(closeTestDatabase)

const send = (person, method, path, body) => request(app)[method](`/api/business${path}`).set('Cookie', person.cookieHeader).send(body)
const createKey = async (scopes = ['conversations:read', 'customers:read'], person = shop.owner) =>
  (await send(person, 'post', '/api-keys', { name: 'Reports', scopes }).expect(201)).body
const callApi = (key, path) => request(app).get(`/api/v1${path}`).set('Authorization', `Bearer ${key}`)

async function startChat(business = shop) {
  const { rows } = await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [business.businessId])
  return (await startVisitorConversation(app, { widgetKey: rows[0].widget_key, name: 'Vera', email: 'vera@example.test' })).conversation.id
}

describe('API keys', () => {
  it('are shown once and stored as a hash', async () => {
    const created = await send(shop.admin, 'post', '/api-keys', { name: ' Reports ', scopes: ['customers:read'] }).expect(201)
    expect(created.headers['cache-control']).toBe('no-store')
    const { key, apiKey } = created.body
    expect(key).toMatch(/^zvk_[A-Za-z0-9_-]{43}$/)
    expect(apiKey).toMatchObject({ name: 'Reports', scopes: ['customers:read'], lastUsedAt: null, keyStart: key.slice(0, 10) })

    const listed = await send(shop.owner, 'get', '/api-keys').expect(200)
    expect(listed.body.apiKeys).toHaveLength(1)
    const stored = await pool.query('SELECT * FROM api_keys')
    const audit = await pool.query('SELECT * FROM audit_log WHERE business_id = $1', [shop.businessId])
    expect(JSON.stringify([listed.body, stored.rows, audit.rows])).not.toContain(key.slice(10))
    expect(audit.rows.map((row) => row.action)).toEqual(['integration.api_key_created'])
  })

  it('open the public API until they are deleted', async () => {
    const { key, apiKey } = await createKey()
    await callApi(key, '/conversations').expect(200)
    expect((await send(shop.owner, 'get', '/api-keys')).body.apiKeys[0].lastUsedAt).not.toBeNull()
    await send(shop.owner, 'delete', `/api-keys/${apiKey.id}`).expect(204)
    await callApi(key, '/conversations').expect(401)
    await send(shop.owner, 'delete', `/api-keys/${apiKey.id}`).expect(404)
  })

  it('are managed by owners and admins, at most ten', async () => {
    await send(shop.agent, 'get', '/api-keys').expect(403)
    await send(shop.agent, 'post', '/api-keys', { name: 'Mine', scopes: ['customers:read'] }).expect(403)
    await send(shop.owner, 'post', '/api-keys', { name: '', scopes: ['customers:read'] }).expect(400)
    await send(shop.owner, 'post', '/api-keys', { name: 'All', scopes: ['everything'] }).expect(400)
    await send(shop.owner, 'post', '/api-keys', { name: 'None', scopes: [] }).expect(400)
    for (let count = 0; count < 10; count += 1) {
      await createKey()
    }
    await send(shop.owner, 'post', '/api-keys', { name: 'One more', scopes: ['customers:read'] }).expect(409)
  })
})

describe('the public API', () => {
  it('reads conversations, messages and customers of its own business only', async () => {
    const conversationId = await startChat()
    const other = await createBusinessWithStaff('other-integrations')
    await pool.query('UPDATE users SET email_verified_at = now()')
    const otherConversationId = await startChat(other)
    const { key } = await createKey()

    const { conversations } = (await callApi(key, '/conversations').expect(200)).body
    expect(conversations.map((item) => item.id)).toEqual([conversationId])
    expect(conversations[0]).toMatchObject({ status: 'open', channel: 'web_widget' })
    expect(JSON.stringify(conversations)).not.toContain('vera')
    expect((await callApi(key, `/conversations/${conversationId}`).expect(200)).body.conversation).toEqual(conversations[0])
    const { messages } = (await callApi(key, `/conversations/${conversationId}/messages`).expect(200)).body
    expect(Object.keys(messages[0]).sort()).toEqual(['body', 'createdAt', 'id', 'senderType'])

    const { customers } = (await callApi(key, '/customers').expect(200)).body
    expect(customers).toHaveLength(1)
    expect((await callApi(key, `/customers/${customers[0].id}`).expect(200)).body.customer).toMatchObject({ email: 'vera@example.test' })

    await callApi(key, `/conversations/${otherConversationId}`).expect(404)
    await callApi(key, `/conversations/${otherConversationId}/messages`).expect(404)
  })

  it('answers only within the scopes of the key', async () => {
    const { key } = await createKey(['conversations:read'])
    await callApi(key, '/conversations').expect(200)
    await callApi(key, '/customers').expect(403)
  })

  it('needs a key, and a key opens nothing else', async () => {
    const { key } = await createKey()
    const refused = await request(app).get('/api/v1/conversations').set('Cookie', shop.owner.cookieHeader).expect(401)
    expect(refused.headers['www-authenticate']).toBe('Bearer')
    await callApi('zvk_wrong', '/conversations').expect(401)
    await request(app).get('/api/conversations').set('Authorization', `Bearer ${key}`).expect(401)
  })
})

describe('webhooks', () => {
  let sent
  let respond

  beforeEach(() => {
    sent = []
    respond = async () => 200
  })

  const createWebhook = async (events = ALL_EVENTS) => (await send(shop.owner, 'post', '/webhooks', { url: URL_TEXT, events }).expect(201)).body
  const readDeliveries = async (webhookId) => (await send(shop.owner, 'get', `/webhooks/${webhookId}/deliveries`).expect(200)).body.deliveries
  const queuedJobs = async () =>
    (await pool.query("SELECT * FROM jobs WHERE queue_name = $1 AND status = 'queued' ORDER BY id", [WEBHOOK_DELIVERY_QUEUE_NAME])).rows

  // Runs every waiting delivery job once, whatever its time.
  async function deliver() {
    const queue = createWebhookDeliveryQueue({
      send: async (message) => {
        sent.push(message)
        return respond()
      },
    })
    for (const row of await queuedJobs()) {
      await pool.query("UPDATE jobs SET status = 'succeeded', finished_at = now() WHERE id = $1", [row.id])
      await queue.handle(toJob(row))
    }
  }

  it('hear about a new, an escalated and a resolved conversation, signed and without personal data', async () => {
    const { webhook, secret } = await createWebhook()
    const conversationId = await startChat()
    const patch = (status) => request(app).patch(`/api/conversations/${conversationId}`).set('Cookie', shop.owner.cookieHeader).send({ status }).expect(200)
    await patch('escalated')
    await patch('resolved')
    await deliver()

    const bodies = sent.map((message) => JSON.parse(message.body))
    expect(bodies.map((body) => [body.type, body.data.status])).toEqual([
      ['conversation.created', 'open'],
      ['conversation.escalated', 'escalated'],
      ['conversation.resolved', 'resolved'],
    ])
    expect(Object.keys(bodies[0].data).sort()).toEqual(['channel', 'conversationId', 'customerId', 'mode', 'status'])
    const [, timestamp, signature] = /^t=(\d+),v1=(.+)$/.exec(sent[0].headers['Zenvyro-Signature'])
    expect(signature).toBe(createHmac('sha256', secret).update(`${timestamp}.${sent[0].body}`).digest('hex'))
    expect(sent[0]).toMatchObject({ url: URL_TEXT, headers: { 'Zenvyro-Event': 'conversation.created', 'Zenvyro-Delivery': bodies[0].id } })

    const deliveries = await readDeliveries(webhook.id)
    expect(deliveries.map((item) => [item.status, item.attemptCount, item.responseStatus])).toEqual(Array(3).fill(['delivered', 1, 200]))
  })

  it('get only the events they asked for, and nothing while switched off', async () => {
    const { webhook } = await createWebhook(['conversation.resolved'])
    await startChat()
    expect(await queuedJobs()).toHaveLength(0)
    await send(shop.admin, 'patch', `/webhooks/${webhook.id}`, { events: ['conversation.created'], isEnabled: false }).expect(200)
    await startChat()
    expect(await queuedJobs()).toHaveLength(0)
    await send(shop.owner, 'post', `/webhooks/${webhook.id}/test`).expect(404)
  })

  it('are tried again later, then given up', async () => {
    const { webhook } = await createWebhook()
    await send(shop.owner, 'post', `/webhooks/${webhook.id}/test`).expect(202)
    respond = async () => 500
    await deliver()
    expect((await readDeliveries(webhook.id))[0]).toMatchObject({ eventType: 'ping', status: 'pending', attemptCount: 1, responseStatus: 500 })
    const [retry] = await queuedJobs()
    expect(new Date(retry.run_at).getTime()).toBeGreaterThan(Date.now() + 20_000)

    respond = async () => {
      throw Object.assign(new Error('connect ECONNREFUSED 10.0.0.5'), { code: 'NOT_PUBLIC_ADDRESS' })
    }
    for (let attempt = 1; attempt < WEBHOOK_MAXIMUM_ATTEMPTS; attempt += 1) {
      await deliver()
    }
    expect(await queuedJobs()).toHaveLength(0)
    expect((await readDeliveries(webhook.id))[0]).toMatchObject({ status: 'failed', attemptCount: WEBHOOK_MAXIMUM_ATTEMPTS, errorCode: 'not_public' })
    expect((await send(shop.owner, 'get', '/webhooks')).body.webhooks[0]).toMatchObject({ isEnabled: true, failureCount: 1 })
  })

  it('are switched off after too many failures, and start fresh when switched on', async () => {
    const { webhook } = await createWebhook()
    await pool.query('UPDATE webhook_endpoints SET failure_count = $1', [WEBHOOK_MAXIMUM_FAILURES - 1])
    await send(shop.owner, 'post', `/webhooks/${webhook.id}/test`).expect(202)
    await pool.query('UPDATE webhook_deliveries SET attempt_count = $1', [WEBHOOK_MAXIMUM_ATTEMPTS - 1])
    respond = async () => 404
    await deliver()
    expect((await send(shop.owner, 'get', '/webhooks')).body.webhooks[0]).toMatchObject({ isEnabled: false, failureCount: WEBHOOK_MAXIMUM_FAILURES })
    const switchedOn = await send(shop.owner, 'patch', `/webhooks/${webhook.id}`, { isEnabled: true }).expect(200)
    expect(switchedOn.body.webhook).toMatchObject({ isEnabled: true, failureCount: 0 })
  })

  it('keep the secret and the full address out of lists and logs', async () => {
    const { webhook, secret } = await createWebhook()
    expect(secret).toMatch(/^whsec_/)
    const listed = await send(shop.owner, 'get', '/webhooks').expect(200)
    const stored = await pool.query('SELECT encrypted_secret FROM webhook_endpoints')
    const audit = await pool.query('SELECT action, details FROM audit_log WHERE business_id = $1', [shop.businessId])
    expect(JSON.stringify([listed.body, stored.rows, audit.rows])).not.toContain(secret)
    expect(audit.rows).toEqual([{ action: 'integration.webhook_created', details: { host: 'shop.example' } }])
    await send(shop.owner, 'delete', `/webhooks/${webhook.id}`).expect(204)
  })

  it('are managed by owners and admins of the business, and need a public address', async () => {
    const { webhook } = await createWebhook()
    await send(shop.agent, 'get', '/webhooks').expect(403)
    const other = await createBusinessWithStaff('other-webhooks')
    await send(other.owner, 'patch', `/webhooks/${webhook.id}`, { isEnabled: false }).expect(404)
    await send(other.owner, 'delete', `/webhooks/${webhook.id}`).expect(404)
    await send(other.owner, 'post', `/webhooks/${webhook.id}/test`).expect(404)
    expect((await send(other.owner, 'get', `/webhooks/${webhook.id}/deliveries`).expect(200)).body.deliveries).toEqual([])
    for (const url of ['http://shop.example/', 'https://localhost/', 'https://169.254.169.254/latest', '']) {
      await send(shop.owner, 'post', '/webhooks', { url, events: ALL_EVENTS }).expect(400)
    }
    await send(shop.owner, 'patch', `/webhooks/${webhook.id}`, { url: 'https://10.0.0.1/' }).expect(400)
    await send(shop.owner, 'patch', `/webhooks/${webhook.id}`, {}).expect(400)
    await send(shop.owner, 'post', '/webhooks', { url: URL_TEXT, events: ['message.created'] }).expect(400)
  })
})
