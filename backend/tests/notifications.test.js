import { createServer } from 'node:http'
import { io as createSocketClient } from 'socket.io-client'
import request from 'supertest'
import { AiProviderError, AI_ERROR_CODES } from '../src/ai/aiProviderError.js'
import { createApp } from '../src/app.js'
import { pool } from '../src/db/databasePool.js'
import { createAutopilotReplyQueue } from '../src/jobs/autopilotReplyJob.js'
import { createSocketRealtimePublisher } from '../src/realtime/realtimePublisher.js'
import { createSocketGateway } from '../src/realtime/socketGateway.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { postVisitorMessage, startVisitorConversation } from './helpers/widgetTestHelper.js'

// Live notices for staff, unread counts and notification settings (#224), with real sockets.

let app
let httpServer
let realtimePublisher
const openClients = []

beforeAll(async () => {
  await prepareTestDatabase()
  httpServer = createServer((incoming, outgoing) => app(incoming, outgoing))
  realtimePublisher = createSocketRealtimePublisher(createSocketGateway(httpServer))
  app = createApp({ realtimePublisher })
  await new Promise((resolve) => httpServer.listen(0, resolve))
})
beforeEach(clearTestDatabase)
afterEach(() => {
  for (const client of openClients.splice(0)) client.close()
})
afterAll(async () => {
  await new Promise((resolve) => httpServer.close(resolve))
  await closeTestDatabase()
})

// Connects a socket that keeps every notice and read event it gets.
async function connect({ cookieHeader, auth }) {
  const client = createSocketClient(`http://localhost:${httpServer.address().port}`, {
    transports: ['websocket'], forceNew: true, reconnection: false, auth, extraHeaders: cookieHeader ? { Cookie: cookieHeader } : {},
  })
  openClients.push(client)
  const received = { kinds: [], notices: [], reads: [] }
  client.on('notification:created', (notice) => {
    received.kinds.push(notice.kind)
    received.notices.push(notice)
  })
  client.on('conversation:read', (event) => received.reads.push(event.conversationId))
  await new Promise((resolve, reject) => {
    client.once('connect', resolve)
    client.once('connect_error', reject)
  })
  return received
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 100))
const requestAs = (person, method, path) => request(app)[method](path).set('Cookie', person.cookieHeader)
const patchConversation = (person, conversationId, changes) => requestAs(person, 'patch', `/api/conversations/${conversationId}`).send(changes)
const readUnread = async (person) => (await requestAs(person, 'get', '/api/conversations/unread')).body.unreadCounts
const markRead = (person, conversationId, lastReadSequence) =>
  requestAs(person, 'put', `/api/conversations/${conversationId}/read`).send({ lastReadSequence })

async function openShop(name) {
  const staff = await createBusinessWithStaff(name)
  const widgetKey = (await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [staff.businessId])).rows[0].widget_key
  const startChat = () => startVisitorConversation(app, { widgetKey, name: 'Riley Customer' })
  return { ...staff, startChat }
}

describe('live notices', () => {
  it('tells staff about a new conversation, but not when the AI answers it', async () => {
    const shop = await openShop('new')
    const other = await openShop('elsewhere')
    const [owner, stranger] = [await connect(shop.owner), await connect(other.owner)]
    const { sessionToken, conversation } = await shop.startChat()
    await postVisitorMessage(app, { sessionToken, body: 'A second message' })
    await settle()
    expect(owner.notices).toEqual([{ kind: 'conversation_started', conversationId: conversation.id, customerName: 'Riley Customer' }])
    expect(stranger.notices).toEqual([])

    await pool.query(`INSERT INTO business_ai_settings (business_id, default_mode) VALUES ($1, 'ai')
                      ON CONFLICT (business_id) DO UPDATE SET default_mode = 'ai'`, [shop.businessId])
    await shop.startChat()
    await settle()
    expect(owner.notices).toHaveLength(1)
  })

  it('tells everyone but the person who escalated, and never the visitor', async () => {
    const shop = await openShop('escalated')
    const { sessionToken, conversation } = await shop.startChat()
    const [owner, admin, agent] = [await connect(shop.owner), await connect(shop.admin), await connect(shop.agent)]
    const visitor = await connect({ auth: { widgetSessionToken: sessionToken } })
    await patchConversation(shop.agent, conversation.id, { status: 'escalated' })
    await settle()
    expect([owner.kinds, admin.kinds, agent.kinds, visitor.kinds]).toEqual([['needs_person'], ['needs_person'], [], []])
  })

  it('tells only the assignee of an assigned conversation', async () => {
    const shop = await openShop('assigned')
    const { conversation } = await shop.startChat()
    const [owner, admin, agent] = [await connect(shop.owner), await connect(shop.admin), await connect(shop.agent)]
    await patchConversation(shop.owner, conversation.id, { assignedAgentId: shop.agent.userId })
    await patchConversation(shop.admin, conversation.id, { status: 'escalated' })
    // Taking it yourself is no news.
    await requestAs(shop.owner, 'post', `/api/conversations/${conversation.id}/takeover`)
    await settle()
    expect([owner.kinds, admin.kinds, agent.kinds]).toEqual([[], [], ['assigned', 'needs_person']])
  })

  it('tells staff when the AI hands over', async () => {
    const shop = await openShop('handover')
    const { conversation, message } = await shop.startChat()
    await pool.query(`UPDATE conversations SET mode = 'ai' WHERE id = $1`, [conversation.id])
    const owner = await connect(shop.owner)
    const queue = createAutopilotReplyQueue({
      completeJson: async () => { throw new AiProviderError(AI_ERROR_CODES.allModelsFailed, 'down') },
      getActiveConfig: async () => ({ id: null, snapshot: { settings: {}, rules: [] } }),
      retrieveKnowledge: async () => [],
      realtimePublisher,
      logger: { log() {}, warn() {}, error() {} },
    })
    await queue.handle({
      businessId: shop.businessId,
      payload: { conversationId: conversation.id, customerMessageId: message.id },
      attemptCount: 1,
      maximumAttemptCount: 5,
    })
    await settle()
    expect(owner.kinds).toEqual(['needs_person'])
  })
})

describe('unread messages', () => {
  it('counts customer messages for each person until they read them', async () => {
    const shop = await openShop('unread')
    const { sessionToken, conversation, message } = await shop.startChat()
    await postVisitorMessage(app, { sessionToken, body: 'Hello?' })
    expect(await readUnread(shop.agent)).toEqual({ [conversation.id]: 2 })

    const otherTab = await connect(shop.agent)
    const ownerTab = await connect(shop.owner)
    expect((await markRead(shop.agent, conversation.id, message.sequenceNumber)).status).toBe(204)
    expect(await readUnread(shop.agent)).toEqual({ [conversation.id]: 1 })
    expect(await readUnread(shop.owner)).toEqual({ [conversation.id]: 2 })
    await settle()
    expect([otherTab.reads, ownerTab.reads]).toEqual([[conversation.id], []])

    // Past the end counts as the newest message, so the next message is unread again. An older number changes nothing.
    await markRead(shop.agent, conversation.id, 999)
    await markRead(shop.agent, conversation.id, 1)
    expect(await readUnread(shop.agent)).toEqual({})
    await postVisitorMessage(app, { sessionToken, body: 'Anyone there?' })
    expect(await readUnread(shop.agent)).toEqual({ [conversation.id]: 1 })
  })

  it('leaves out resolved conversations and messages from before the person joined', async () => {
    const shop = await openShop('left-out')
    const { conversation } = await shop.startChat()
    await pool.query(`UPDATE users SET unread_since = now() WHERE id = $1`, [shop.agent.userId])
    expect(await readUnread(shop.agent)).toEqual({})
    await patchConversation(shop.owner, conversation.id, { status: 'resolved' })
    expect(await readUnread(shop.owner)).toEqual({})
  })

  it('counts what the AI answered only once a person takes over', async () => {
    const shop = await openShop('ai-answers')
    const { conversation } = await shop.startChat()
    await pool.query("UPDATE conversations SET mode = 'ai' WHERE id = $1", [conversation.id])
    expect(await readUnread(shop.agent)).toEqual({})
    await requestAs(shop.owner, 'post', `/api/conversations/${conversation.id}/takeover`).expect(200)
    expect(await readUnread(shop.agent)).toEqual({ [conversation.id]: 1 })
  })

  it("refuses another business's conversation and a bad number", async () => {
    const shop = await openShop('mine')
    const other = await openShop('theirs')
    const { conversation } = await other.startChat()
    expect((await markRead(shop.owner, conversation.id, 1)).status).toBe(404)
    expect(await readUnread(shop.owner)).toEqual({})
    for (const lastReadSequence of [-1, 1.5, '1', null, 3_000_000_000]) {
      expect((await markRead(other.owner, conversation.id, lastReadSequence)).status).toBe(400)
    }
  })
})

describe('notification settings', () => {
  const PATH = '/api/account/notifications'

  it('are on by default and saved per person', async () => {
    const { owner, agent } = await createBusinessWithStaff('settings')
    expect((await requestAs(agent, 'get', PATH)).body).toEqual({
      notifications: { newConversations: true, needsPerson: true, assignments: true, escalationEmails: false },
    })
    const saved = await requestAs(agent, 'patch', PATH).send({ newConversations: false })
    expect(saved.body.notifications).toEqual({ newConversations: false, needsPerson: true, assignments: true, escalationEmails: false })
    expect((await requestAs(agent, 'get', PATH)).body.notifications.newConversations).toBe(false)
    expect((await requestAs(owner, 'get', PATH)).body.notifications).toMatchObject({ newConversations: true, escalationEmails: true })
  })

  it.each([{}, { newConversations: 'no' }, { unknown: true }])('refuses %j', async (body) => {
    const { owner } = await createBusinessWithStaff('bad-settings')
    expect((await requestAs(owner, 'patch', PATH).send(body)).status).toBe(400)
  })
})
