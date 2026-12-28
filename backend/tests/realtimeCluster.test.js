import { createServer } from 'node:http'
import { io as createSocketClient } from 'socket.io-client'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { pool } from '../src/db/databasePool.js'
import { MESSAGE_CREATED_EVENT, CONVERSATION_CREATED_EVENT } from '../src/realtime/realtimeEventNames.js'
import { createRealtimeCluster, createSendOnlySocketServer } from '../src/realtime/realtimeCluster.js'
import { createSocketRealtimePublisher } from '../src/realtime/realtimePublisher.js'
import { createSocketGateway } from '../src/realtime/socketGateway.js'
import { createGracefulShutdown } from '../src/lifecycle/gracefulShutdown.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase, ownerPool } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { postVisitorMessage } from './helpers/widgetTestHelper.js'

// Live events between processes (#179). Each "process" here has its own cluster, connections and Socket.IO server,
// so the only thing they share is Postgres, as in production.
const silentLogger = { info() {}, warn() {}, error() {} }
const openClients = []
let firstApi
let secondApi
let worker

async function startApi() {
  const cluster = createRealtimeCluster({ logger: silentLogger })
  const holder = {}
  const httpServer = createServer((incoming, outgoing) => holder.app(incoming, outgoing))
  const socketServer = createSocketGateway(httpServer, { adapter: cluster.adapter })
  holder.app = createApp({ realtimePublisher: createSocketRealtimePublisher(socketServer) })
  await new Promise((resolve) => httpServer.listen(0, resolve))
  return { app: holder.app, cluster, socketServer, httpServer, port: httpServer.address().port }
}

function connect(api, { auth, cookieHeader }) {
  const client = createSocketClient(`http://localhost:${api.port}`, {
    transports: ['websocket'], forceNew: true, reconnection: false, auth, extraHeaders: cookieHeader ? { Cookie: cookieHeader } : {},
  })
  openClients.push(client)
  return new Promise((resolve, reject) => {
    client.once('connect', () => resolve(client))
    client.once('connect_error', reject)
  })
}

const nextEvent = (client, name) => new Promise((resolve) => client.once(name, resolve))

// closedPids: connections that were just cut. Postgres can still list them for a moment.
async function countListeners(closedPids = []) {
  const result = await ownerPool.query(
    `SELECT count(*)::int AS listeners FROM pg_stat_activity
     WHERE application_name = 'zenvyro-realtime' AND datname = current_database() AND query LIKE 'LISTEN%'
       AND pid <> ALL ($1::int[])`,
    [closedPids],
  )
  return result.rows[0].listeners
}

async function waitForListeners(expectedCount, closedPids = []) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if ((await countListeners(closedPids)) === expectedCount) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`Expected ${expectedCount} listening connections.`)
}

async function openChat(staff) {
  const widgetKey = (await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [staff.businessId])).rows[0].widget_key
  return (await request(firstApi.app).post('/api/widget/sessions').send({ widgetKey })).body.sessionToken
}

beforeAll(async () => {
  await prepareTestDatabase()
  firstApi = await startApi()
  secondApi = await startApi()
  const cluster = createRealtimeCluster({ logger: silentLogger })
  const socketServer = createSendOnlySocketServer(cluster)
  worker = { cluster, socketServer, publisher: createSocketRealtimePublisher(socketServer) }
  await waitForListeners(3)
})

beforeEach(clearTestDatabase)

afterEach(() => {
  for (const client of openClients.splice(0)) client.close()
})

afterAll(async () => {
  for (const api of [firstApi, secondApi]) {
    await api.cluster.close(api.socketServer)
    await new Promise((resolve) => api.httpServer.close(resolve))
  }
  await worker.cluster.close(worker.socketServer)
  await closeTestDatabase()
})

describe('live events between processes (#179)', () => {
  it('delivers a first message and its new conversation from one API to the sockets of another', async () => {
    const staff = await createBusinessWithStaff('two-apis')
    const sessionToken = await openChat(staff)
    const visitorSocket = await connect(secondApi, { auth: { widgetSessionToken: sessionToken } })
    const staffSocket = await connect(secondApi, { cookieHeader: staff.owner.cookieHeader })
    const visitorEvent = nextEvent(visitorSocket, MESSAGE_CREATED_EVENT)
    const inboxEvent = nextEvent(staffSocket, CONVERSATION_CREATED_EVENT)

    const { message } = (await postVisitorMessage(firstApi.app, { sessionToken, body: 'Hello from the other server' })).body

    expect((await inboxEvent).conversation.id).toBe(message.conversationId)
    expect((await visitorEvent).message.id).toBe(message.id)
  })

  it('delivers what the worker writes to an open widget, also when it is too long for NOTIFY', async () => {
    const staff = await createBusinessWithStaff('worker')
    const sessionToken = await openChat(staff)
    const { message } = (await postVisitorMessage(firstApi.app, { sessionToken, body: 'Do you ship to Spain?' })).body
    const visitorSocket = await connect(firstApi, { auth: { widgetSessionToken: sessionToken } })

    // The visitor's own message can still be on its way between the servers, so only the AI's messages count.
    const nextAiMessage = () =>
      new Promise((resolve) => {
        const takeAiMessage = ({ message: received }) => {
          if (received.senderType !== 'ai') return
          visitorSocket.off(MESSAGE_CREATED_EVENT, takeAiMessage)
          resolve(received)
        }
        visitorSocket.on(MESSAGE_CREATED_EVENT, takeAiMessage)
      })

    for (const body of ['Yes, we do.', '\u20ac'.repeat(5000)]) {
      const received = nextAiMessage()
      const row = (
        await pool.query(
          `INSERT INTO messages (business_id, conversation_id, sender_type, body) VALUES ($1, $2, 'ai', $3) RETURNING *`,
          [staff.businessId, message.conversationId, body],
        )
      ).rows[0]
      worker.publisher.publish([
        { type: 'message.created', businessId: staff.businessId, conversationId: message.conversationId, message: row },
      ])
      expect((await received).body).toBe(body)
    }
  })

  it('keeps the order of events', async () => {
    const staff = await createBusinessWithStaff('order')
    const staffSocket = await connect(firstApi, { cookieHeader: staff.owner.cookieHeader })
    const received = []
    const allReceived = new Promise((resolve) => {
      staffSocket.on(CONVERSATION_CREATED_EVENT, (event) => {
        received.push(event.conversation.id)
        if (received.length === 50) resolve()
      })
    })
    const ids = Array.from({ length: 50 }, (_unused, index) => index)
    worker.publisher.publish(ids.map((id) => ({ type: 'conversation.created', businessId: staff.businessId, conversation: { id } })))
    await allReceived
    expect(received).toEqual(ids)
  })

  it('signs a person out on every API', async () => {
    const staff = await createBusinessWithStaff('sign-out')
    const staffSocket = await connect(secondApi, { cookieHeader: staff.owner.cookieHeader })
    const disconnected = nextEvent(staffSocket, 'disconnect')
    await request(firstApi.app).post('/api/authentication/sign-out').set('Cookie', staff.owner.cookieHeader)
    expect(await disconnected).toBe('io server disconnect')
  })

  it('listens again after losing its database connection', async () => {
    const staff = await createBusinessWithStaff('reconnect')
    const staffSocket = await connect(firstApi, { cookieHeader: staff.owner.cookieHeader })
    const closed = await ownerPool.query(
      `SELECT pid, pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE application_name = 'zenvyro-realtime' AND datname = current_database()`,
    )
    await waitForListeners(3, closed.rows.map(({ pid }) => pid))
    const received = nextEvent(staffSocket, CONVERSATION_CREATED_EVENT)
    worker.publisher.publish([{ type: 'conversation.created', businessId: staff.businessId, conversation: { id: 'after' } }])
    expect((await received).conversation.id).toBe('after')
  })

  it('sends waiting events before closing, and leaves the sockets of other APIs open', async () => {
    const staff = await createBusinessWithStaff('shutdown')
    const staffSocket = await connect(secondApi, { cookieHeader: staff.owner.cookieHeader })
    const stopping = await startApi()
    await waitForListeners(4)
    const ownSocket = await connect(stopping, { cookieHeader: staff.owner.cookieHeader })
    const ownDisconnected = nextEvent(ownSocket, 'disconnect')
    const received = nextEvent(staffSocket, CONVERSATION_CREATED_EVENT)
    const exitCodes = []

    createSocketRealtimePublisher(stopping.socketServer).publish([
      { type: 'conversation.created', businessId: staff.businessId, conversation: { id: 'last' } },
    ])
    await createGracefulShutdown({
      httpServer: stopping.httpServer,
      socketServer: stopping.socketServer,
      closeRealtime: () => stopping.cluster.close(stopping.socketServer),
      exit: (code) => exitCodes.push(code),
      logger: silentLogger,
    }).shutdown('SIGTERM')

    expect(exitCodes).toEqual([0])
    expect((await received).conversation.id).toBe('last')
    await ownDisconnected
    expect(staffSocket.connected).toBe(true)
    expect(await countListeners()).toBe(3)
  })
})
