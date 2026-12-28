import { createServer } from 'node:http'
import request from 'supertest'
import { io as createSocketClient } from 'socket.io-client'
import { createApp } from '../src/app.js'
import { createSocketRealtimePublisher } from '../src/realtime/realtimePublisher.js'
import { createSocketGateway } from '../src/realtime/socketGateway.js'
import { signUserId } from '../src/services/identityVerificationService.js'
import { pool } from '../src/db/databasePool.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { postVisitorMessage, startVisitorConversation } from './helpers/widgetTestHelper.js'

// Blocking a customer (#166): their chat closes at once and stays closed until a manager unblocks them.

let httpServer
let serverPort
let app
let shop
let widgetKey

beforeAll(async () => {
  await prepareTestDatabase()
  httpServer = createServer((incoming, outgoing) => app(incoming, outgoing))
  app = createApp({ realtimePublisher: createSocketRealtimePublisher(createSocketGateway(httpServer)) })
  await new Promise((resolve) => httpServer.listen(0, resolve))
  serverPort = httpServer.address().port
})

beforeEach(async () => {
  await clearTestDatabase()
  shop = await createBusinessWithStaff('blocking')
  widgetKey = (await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [shop.businessId])).rows[0].widget_key
})

afterAll(async () => {
  await new Promise((resolve) => httpServer.close(resolve))
  await closeTestDatabase()
})

const asPerson = (person, method, path) => request(app)[method](path).set('Cookie', person.cookieHeader)
const readConversation = async (conversationId) => (await asPerson(shop.agent, 'get', `/api/conversations/${conversationId}`)).body.conversation
const readSession = (sessionToken) => request(app).get('/api/widget/session').set('Authorization', `Bearer ${sessionToken}`)

async function startChat() {
  const chat = await startVisitorConversation(app, { widgetKey, name: 'Visitor' })
  return { ...chat, customerId: (await readConversation(chat.conversation.id)).customerId }
}

function connectVisitor(sessionToken) {
  const socket = createSocketClient(`http://localhost:${serverPort}`, {
    transports: ['websocket'], forceNew: true, reconnection: false, auth: { widgetSessionToken: sessionToken },
  })
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket))
    socket.once('connect_error', (error) => { socket.close(); reject(error) })
  })
}

describe('blocking a customer (#166)', () => {
  it('closes the chat and its socket, refuses new messages, and gives the chat back when unblocked', async () => {
    const { sessionToken, conversation, customerId } = await startChat()
    const socket = await connectVisitor(sessionToken)
    const disconnected = new Promise((resolve) => socket.once('disconnect', resolve))

    const blocked = await asPerson(shop.admin, 'put', `/api/customers/${customerId}/block`)
    expect([blocked.status, blocked.body]).toEqual([200, { customer: { id: customerId, isBlocked: true } }])
    expect(await disconnected).toBe('io server disconnect')

    expect((await readConversation(conversation.id)).isCustomerBlocked).toBe(true)
    expect((await readSession(sessionToken)).status).toBe(403)
    expect((await postVisitorMessage(app, { sessionToken, body: 'Still here' })).status).toBe(403)
    await expect(connectVisitor(sessionToken)).rejects.toThrow()

    expect((await asPerson(shop.owner, 'delete', `/api/customers/${customerId}/block`)).body.customer.isBlocked).toBe(false)
    expect((await postVisitorMessage(app, { sessionToken, body: 'Back again' })).status).toBe(201)
  })

  it('stops the AI reply that was waiting, and leaves other customers alone', async () => {
    const chat = await startChat()
    const otherChat = await startChat()
    await pool.query(
      `INSERT INTO jobs (queue_name, business_id, payload) VALUES ('autopilot_reply', $1, $2), ('autopilot_reply', $1, $3)`,
      [shop.businessId, JSON.stringify({ conversationId: chat.conversation.id }), JSON.stringify({ conversationId: otherChat.conversation.id })],
    )

    await asPerson(shop.owner, 'put', `/api/customers/${chat.customerId}/block`)

    const queued = await pool.query("SELECT payload->>'conversationId' AS id FROM jobs WHERE queue_name = 'autopilot_reply' AND status = 'queued'")
    expect(queued.rows.map((row) => row.id)).toEqual([otherChat.conversation.id])
    expect((await postVisitorMessage(app, { sessionToken: otherChat.sessionToken, body: 'Hi' })).status).toBe(201)
  })

  it('keeps a signed customer out of a new chat too (#217)', async () => {
    const { secret } = (await asPerson(shop.owner, 'post', '/api/business/identity-verification/secret')).body.identityVerification
    const start = () =>
      request(app).post('/api/widget/sessions').send({ widgetKey, userId: 'c-1', userHash: signUserId({ secret, userId: 'c-1' }) })
    const first = (await start()).body.sessionToken
    const waiting = (await start()).body.sessionToken
    const { conversationId } = (await postVisitorMessage(app, { sessionToken: first, body: 'Hello' })).body.message
    const { customerId } = await readConversation(conversationId)

    await asPerson(shop.owner, 'put', `/api/customers/${customerId}/block`)

    expect((await start()).status).toBe(403)
    // A chat opened before the block, with no message yet.
    expect((await postVisitorMessage(app, { sessionToken: waiting, body: 'Hello' })).status).toBe(403)
  })

  it('writes one activity log entry per change', async () => {
    const { customerId } = await startChat()
    await asPerson(shop.owner, 'put', `/api/customers/${customerId}/block`)
    await asPerson(shop.owner, 'put', `/api/customers/${customerId}/block`)
    await asPerson(shop.owner, 'delete', `/api/customers/${customerId}/block`)

    const { events } = (await asPerson(shop.owner, 'get', '/api/audit-log?action=customer')).body
    expect(events.map((event) => [event.action, event.targetId])).toEqual([['customer.unblocked', customerId], ['customer.blocked', customerId]])
  })

  it('is for owners and admins of the same business', async () => {
    const { customerId } = await startChat()
    const otherShop = await createBusinessWithStaff('other')

    expect((await asPerson(shop.agent, 'put', `/api/customers/${customerId}/block`)).status).toBe(403)
    expect((await asPerson(otherShop.owner, 'put', `/api/customers/${customerId}/block`)).status).toBe(404)
    expect((await asPerson(shop.owner, 'put', '/api/customers/not-an-id/block')).status).toBe(404)
    expect((await request(app).put(`/api/customers/${customerId}/block`)).status).toBe(401)
  })
})
