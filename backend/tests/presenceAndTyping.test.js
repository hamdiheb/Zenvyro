import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from '@jest/globals'
import { createServer } from 'node:http'
import { io as createSocketClient } from 'socket.io-client'
import { pool } from '../src/db/databasePool.js'
import { createSocketGateway } from '../src/realtime/socketGateway.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { app } from './helpers/testApp.js'
import { startVisitorConversation } from './helpers/widgetTestHelper.js'

// #232: who of the team is online, and the "someone is writing" sign for the visitor.

const PRESENCE = 'staff:presence'
const STAFF_TYPING = 'conversation:typing'
const AGENT_TYPING = 'conversation:agent_typing'
const GRACE_MILLISECONDS = 150
const TYPING_TIMEOUT_MILLISECONDS = 200

let httpServer
let port
let clients = []

beforeAll(async () => {
  await prepareTestDatabase()
  httpServer = createServer()
  createSocketGateway(httpServer, { presenceGraceMilliseconds: GRACE_MILLISECONDS, typingTimeoutMilliseconds: TYPING_TIMEOUT_MILLISECONDS })
  await new Promise((resolve) => httpServer.listen(0, resolve))
  port = httpServer.address().port
})
beforeEach(clearTestDatabase)
afterEach(async () => {
  clients.forEach((client) => client.close())
  clients = []
  await wait(GRACE_MILLISECONDS + 50)
})
afterAll(async () => {
  await new Promise((resolve) => httpServer.close(resolve))
  await closeTestDatabase()
})

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))

async function waitUntil(check) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (check()) return
    await wait(20)
  }
  throw new Error('The expected event did not arrive.')
}

// A connected client with every presence and typing event it received.
async function connect(options) {
  const client = createSocketClient(`http://localhost:${port}`, { transports: ['websocket'], forceNew: true, reconnection: false, ...options })
  clients.push(client)
  client.presence = []
  client.typing = []
  client.on(PRESENCE, ({ onlineUserIds }) => client.presence.push([...onlineUserIds].sort()))
  client.on(AGENT_TYPING, (event) => client.typing.push(event))
  await new Promise((resolve, reject) => {
    client.once('connect', resolve)
    client.once('connect_error', reject)
  })
  return client
}
const connectStaff = (staff) => connect({ extraHeaders: { Cookie: staff.cookieHeader } })
const connectVisitor = (sessionToken) => connect({ auth: { widgetSessionToken: sessionToken } })
const join = (client, conversationId) => new Promise((resolve) => client.emit('conversation:join', { conversationId }, resolve))

describe('presence', () => {
  it('tells the team who is online, and only that team', async () => {
    const { owner, agent } = await createBusinessWithStaff('presence')
    const other = await createBusinessWithStaff('presence-other')
    const ownerClient = await connectStaff(owner)
    const otherClient = await connectStaff(other.owner)
    await waitUntil(() => ownerClient.presence.length === 1)
    expect(ownerClient.presence).toEqual([[owner.userId]])

    const agentClient = await connectStaff(agent)
    const both = [owner.userId, agent.userId].sort()
    await waitUntil(() => ownerClient.presence.length === 2 && agentClient.presence.length === 1)
    expect(ownerClient.presence.at(-1)).toEqual(both)
    expect(agentClient.presence.at(-1)).toEqual(both)

    agentClient.close()
    await waitUntil(() => ownerClient.presence.length === 3)
    expect(ownerClient.presence.at(-1)).toEqual([owner.userId])
    expect(otherClient.presence).toEqual([[other.owner.userId]])
  })

  it('keeps someone online through a reload and while another tab is open', async () => {
    const { owner, agent } = await createBusinessWithStaff('presence-tabs')
    const ownerClient = await connectStaff(owner)
    const firstTab = await connectStaff(agent)
    const secondTab = await connectStaff(agent)
    await waitUntil(() => secondTab.presence.length === 1)
    firstTab.close()
    await wait(GRACE_MILLISECONDS * 2)
    secondTab.close()
    await wait(GRACE_MILLISECONDS / 3)
    await connectStaff(agent)
    await wait(GRACE_MILLISECONDS * 2)
    expect(ownerClient.presence).toEqual([[owner.userId], [owner.userId, agent.userId].sort()])
  })
})

describe('typing', () => {
  async function openConversation(name) {
    const staff = await createBusinessWithStaff(name)
    const { rows } = await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [staff.businessId])
    const visitorChat = await startVisitorConversation(app, { widgetKey: rows[0].widget_key })
    return { ...staff, conversationId: visitorChat.conversation.id, visitor: await connectVisitor(visitorChat.sessionToken) }
  }

  it('shows the visitor once that someone writes, never who, and stops when told', async () => {
    const { agent, visitor, conversationId } = await openConversation('typing')
    const client = await connectStaff(agent)
    await join(client, conversationId)
    client.emit(STAFF_TYPING, { conversationId, isTyping: true })
    client.emit(STAFF_TYPING, { conversationId, isTyping: true })
    client.emit(STAFF_TYPING, { conversationId, isTyping: false })
    await waitUntil(() => visitor.typing.length === 2)
    expect(visitor.typing).toEqual([{ conversationId, isTyping: true }, { conversationId, isTyping: false }])
    expect(visitor.presence).toEqual([])
  })

  it('stops by itself after silence, after leaving and after a lost connection', async () => {
    const { agent, visitor, conversationId } = await openConversation('typing-stop')
    const client = await connectStaff(agent)
    await join(client, conversationId)
    client.emit(STAFF_TYPING, { conversationId, isTyping: true })
    await waitUntil(() => visitor.typing.length === 2)

    client.emit(STAFF_TYPING, { conversationId, isTyping: true })
    client.emit('conversation:leave', { conversationId })
    await waitUntil(() => visitor.typing.length === 4)

    await join(client, conversationId)
    client.emit(STAFF_TYPING, { conversationId, isTyping: true })
    await waitUntil(() => visitor.typing.length === 5)
    client.close()
    await waitUntil(() => visitor.typing.length === 6)
    expect(visitor.typing.map((event) => event.isTyping)).toEqual([true, false, true, false, true, false])
  })

  it('ignores staff who did not open the conversation, other businesses, visitors and bad values', async () => {
    const { agent, visitor, conversationId } = await openConversation('typing-refused')
    const other = await createBusinessWithStaff('typing-other')
    const notJoined = await connectStaff(agent)
    const stranger = await connectStaff(other.owner)
    await join(stranger, conversationId)
    for (const client of [notJoined, stranger, visitor]) {
      client.emit(STAFF_TYPING, { conversationId, isTyping: true })
    }
    await join(notJoined, conversationId)
    for (const badEvent of [null, 'text', {}, { conversationId: 7, isTyping: true }, { conversationId, isTyping: 'yes' }]) {
      notJoined.emit(STAFF_TYPING, badEvent)
    }
    await wait(100)
    expect(visitor.typing).toEqual([])
    expect(notJoined.connected).toBe(true)
  })
})
