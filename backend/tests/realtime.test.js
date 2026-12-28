import request from 'supertest'
import { createServer } from 'node:http'
import { io as createSocketClient } from 'socket.io-client'
import { createApp } from '../src/app.js'
import { createSocketRealtimePublisher } from '../src/realtime/realtimePublisher.js'
import { environmentConfig } from '../src/config/environmentConfig.js'
import { CONVERSATION_JOIN_LIMIT, createSocketGateway } from '../src/realtime/socketGateway.js'
import { pool } from '../src/db/databasePool.js'
import {
  CONVERSATION_JOIN_EVENT,
  CONVERSATION_LEAVE_EVENT,
  MESSAGE_CREATED_EVENT,
  CONVERSATION_DELETED_EVENT,
} from '../src/realtime/realtimeEventNames.js'
import {
  prepareTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
} from './helpers/databaseTestHelper.js'
import { sendApprovedStaffReply } from './helpers/draftTestHelper.js'
import { insertStaffMemberWithSession } from './helpers/staffTestHelper.js'
import { postVisitorMessage, startVisitorConversation } from './helpers/widgetTestHelper.js'

// Short, so the test of an expired session does not wait the production 60 s (#147).
const TEST_SESSION_CHECK_INTERVAL_MILLISECONDS = 200

const SESSION_COOKIE_NAME = environmentConfig.sessionCookieName

function extractSessionCookieHeader(response) {
  const setCookieHeaders = response.headers['set-cookie'] ?? []
  const sessionCookie = setCookieHeaders.find((header) => header.startsWith(`${SESSION_COOKIE_NAME}=`))
  return sessionCookie.split(';')[0]
}

async function signUpBusinessOwner({ businessName, email }) {
  const response = await request(app)
    .post('/api/authentication/sign-up')
    .send({ businessName, name: 'Staff Member', email, password: 'correct-horse-battery' })
  if (response.status !== 201) {
    throw new Error(`Sign-up failed with ${response.status}: ${JSON.stringify(response.body)}`)
  }
  return {
    cookieHeader: extractSessionCookieHeader(response),
    businessId: response.body.business.id,
    userId: response.body.user.id,
  }
}

// Waits for the client to connect, or rejects with the server's connect error message.
function connectSocketClient(serverPort, cookieHeader, { origin, transport = 'websocket' } = {}) {
  const socketClient = createSocketClient(`http://localhost:${serverPort}`, {
    transports: [transport],
    forceNew: true,
    reconnection: false,
    extraHeaders: { ...(cookieHeader ? { Cookie: cookieHeader } : {}), ...(origin ? { Origin: origin } : {}) },
  })
  return new Promise((resolve, reject) => {
    socketClient.once('connect', () => resolve(socketClient))
    socketClient.once('connect_error', (error) => {
      socketClient.close()
      reject(error)
    })
  })
}

let httpServer
let serverPort
let app

beforeAll(async () => {
  await prepareTestDatabase()
  // The same wiring as server.js: the HTTP server forwards to the app, which is built once the gateway exists.
  httpServer = createServer((request, response) => app(request, response))
  const socketServer = createSocketGateway(httpServer, { sessionCheckIntervalMilliseconds: TEST_SESSION_CHECK_INTERVAL_MILLISECONDS })
  app = createApp({ realtimePublisher: createSocketRealtimePublisher(socketServer) })
  await new Promise((resolve) => httpServer.listen(0, resolve))
  serverPort = httpServer.address().port
})

beforeEach(async () => {
  await clearTestDatabase()
})

afterAll(async () => {
  await new Promise((resolve) => httpServer.close(resolve))
  await closeTestDatabase()
})

describe('Socket.IO authentication', () => {
  it('rejects a connection without a session cookie', async () => {
    await expect(connectSocketClient(serverPort, null)).rejects.toThrow('You must be signed in.')
  })

  it('rejects a connection with a session cookie that does not match any session', async () => {
    const unknownCookieHeader = `${SESSION_COOKIE_NAME}=not-a-real-session-token`
    await expect(connectSocketClient(serverPort, unknownCookieHeader)).rejects.toThrow(
      'Your session has ended. Please sign in again.',
    )
  })

  it('accepts a connection that carries a live staff session cookie', async () => {
    const { cookieHeader } = await signUpBusinessOwner({
      businessName: 'Socket Shop',
      email: 'owner@socket-shop.test',
    })

    const socketClient = await connectSocketClient(serverPort, cookieHeader)
    expect(socketClient.connected).toBe(true)
    socketClient.close()
  })

  it.each(['websocket', 'polling'])('refuses a %s connection from another website, even with a live session (#169)', async (transport) => {
    const { cookieHeader } = await signUpBusinessOwner({ businessName: 'Socket Shop', email: 'owner@socket-shop.test' })

    await expect(
      connectSocketClient(serverPort, cookieHeader, { origin: 'https://other-site.example', transport }),
    ).rejects.toThrow()

    const socketClient = await connectSocketClient(serverPort, cookieHeader, { origin: 'http://localhost:5173', transport })
    expect(socketClient.connected).toBe(true)
    socketClient.close()
  })
})

async function insertConversationForBusiness(businessId, customerName) {
  const customerResult = await pool.query(
    `INSERT INTO customers (business_id, name) VALUES ($1, $2) RETURNING id`,
    [businessId, customerName],
  )
  const conversationResult = await pool.query(
    `INSERT INTO conversations (business_id, customer_id) VALUES ($1, $2) RETURNING id`,
    [businessId, customerResult.rows[0].id],
  )
  return conversationResult.rows[0].id
}

// Emits an event and resolves with the acknowledgement the server sends back.
function emitWithAcknowledgement(socketClient, eventName, payload) {
  return new Promise((resolve) => socketClient.emit(eventName, payload, resolve))
}

describe('conversation rooms', () => {
  it('limits how fast one socket can join conversations (#169)', async () => {
    const { cookieHeader, businessId } = await signUpBusinessOwner({ businessName: 'Socket Shop', email: 'owner@socket-shop.test' })
    const conversationId = await insertConversationForBusiness(businessId, 'Visitor')
    const socketClient = await connectSocketClient(serverPort, cookieHeader)

    const answers = await Promise.all(
      Array.from({ length: CONVERSATION_JOIN_LIMIT.capacity + 10 }, () =>
        emitWithAcknowledgement(socketClient, CONVERSATION_JOIN_EVENT, { conversationId }),
      ),
    )
    socketClient.close()

    expect(answers[0].isSuccessful).toBe(true)
    expect(answers.at(-1)).toEqual({ isSuccessful: false, error: 'Too many requests. Please wait a moment.' })
  })

  it('lets a socket join a conversation that belongs to its business', async () => {
    const { cookieHeader, businessId } = await signUpBusinessOwner({
      businessName: 'Room Shop',
      email: 'owner@room-shop.test',
    })
    const conversationId = await insertConversationForBusiness(businessId, 'Ada Customer')

    const socketClient = await connectSocketClient(serverPort, cookieHeader)
    const acknowledgement = await emitWithAcknowledgement(socketClient, CONVERSATION_JOIN_EVENT, { conversationId })
    expect(acknowledgement).toEqual({ isSuccessful: true, conversationId })
    socketClient.close()
  })

  it('refuses to join a conversation that belongs to another business', async () => {
    const { businessId: otherBusinessId } = await signUpBusinessOwner({
      businessName: 'Other Shop',
      email: 'owner@other-shop.test',
    })
    const otherConversationId = await insertConversationForBusiness(otherBusinessId, 'Other Customer')

    const { cookieHeader } = await signUpBusinessOwner({
      businessName: 'Intruder Shop',
      email: 'owner@intruder-shop.test',
    })
    const socketClient = await connectSocketClient(serverPort, cookieHeader)
    const acknowledgement = await emitWithAcknowledgement(socketClient, CONVERSATION_JOIN_EVENT, {
      conversationId: otherConversationId,
    })
    expect(acknowledgement).toEqual({ isSuccessful: false, error: 'Conversation not found.' })
    socketClient.close()
  })

  it('refuses a malformed conversation id without touching the database', async () => {
    const { cookieHeader } = await signUpBusinessOwner({
      businessName: 'Malformed Shop',
      email: 'owner@malformed-shop.test',
    })
    const socketClient = await connectSocketClient(serverPort, cookieHeader)
    const acknowledgement = await emitWithAcknowledgement(socketClient, CONVERSATION_JOIN_EVENT, {
      conversationId: 'not-a-uuid',
    })
    expect(acknowledgement).toEqual({ isSuccessful: false, error: 'Conversation not found.' })
    socketClient.close()
  })

  it('acknowledges a leave request for a joined conversation', async () => {
    const { cookieHeader, businessId } = await signUpBusinessOwner({
      businessName: 'Leave Shop',
      email: 'owner@leave-shop.test',
    })
    const conversationId = await insertConversationForBusiness(businessId, 'Leaving Customer')

    const socketClient = await connectSocketClient(serverPort, cookieHeader)
    await emitWithAcknowledgement(socketClient, CONVERSATION_JOIN_EVENT, { conversationId })
    const acknowledgement = await emitWithAcknowledgement(socketClient, CONVERSATION_LEAVE_EVENT, { conversationId })
    expect(acknowledgement).toEqual({ isSuccessful: true, conversationId })
    socketClient.close()
  })
})

describe('message broadcast to a conversation room', () => {
  it('delivers a staff message to sockets in the room and not to other businesses', async () => {
    const { cookieHeader: staffCookieHeader, businessId } = await signUpBusinessOwner({
      businessName: 'Broadcast Shop',
      email: 'owner@broadcast-shop.test',
    })
    const conversationId = await insertConversationForBusiness(businessId, 'Broadcast Customer')
    const { cookieHeader: otherCookieHeader } = await signUpBusinessOwner({
      businessName: 'Bystander Shop',
      email: 'owner@bystander-shop.test',
    })

    const joinedSocketClient = await connectSocketClient(serverPort, staffCookieHeader)
    await emitWithAcknowledgement(joinedSocketClient, CONVERSATION_JOIN_EVENT, { conversationId })
    const bystanderSocketClient = await connectSocketClient(serverPort, otherCookieHeader)
    const receivedByBystander = []
    bystanderSocketClient.on(MESSAGE_CREATED_EVENT, (event) => receivedByBystander.push(event))

    const receivedMessagePromise = new Promise((resolve) => {
      joinedSocketClient.once(MESSAGE_CREATED_EVENT, resolve)
    })
    const postResponse = await sendApprovedStaffReply(app, { cookieHeader: staffCookieHeader, conversationId: conversationId, body: 'Hello from the agent' })
    expect(postResponse.status).toBe(201)

    const receivedEvent = await receivedMessagePromise
    expect(receivedEvent.conversationId).toBe(conversationId)
    expect(receivedEvent.message).toEqual(postResponse.body.message)
    expect(receivedEvent.message.body).toBe('Hello from the agent')

    // The other business's socket is connected but never joined this room, so it must receive nothing.
    expect(receivedByBystander).toEqual([])

    joinedSocketClient.close()
    bystanderSocketClient.close()
  })

  it('gives a staff socket in the room the sender id of the agent message', async () => {
    const { cookieHeader, businessId, userId } = await signUpBusinessOwner({
      businessName: 'Staff Sender Shop',
      email: 'owner@staff-sender-shop.test',
    })
    const conversationId = await insertConversationForBusiness(businessId, 'Staff Sender Customer')

    const staffSocketClient = await connectSocketClient(serverPort, cookieHeader)
    try {
      await emitWithAcknowledgement(staffSocketClient, CONVERSATION_JOIN_EVENT, { conversationId })
      const receivedMessagePromise = new Promise((resolve) => {
        staffSocketClient.once(MESSAGE_CREATED_EVENT, resolve)
      })

      const postResponse = await sendApprovedStaffReply(app, { cookieHeader: cookieHeader, conversationId: conversationId, body: 'Staff sender check' })
      expect(postResponse.status).toBe(201)

      const receivedEvent = await receivedMessagePromise
      expect(receivedEvent.message.senderId).toBe(userId)
    } finally {
      staffSocketClient.close()
    }
  })
})

// Connects as a website visitor. The widget session token goes in the handshake auth object, not a cookie.
// cookieHeader simulates a browser that is also signed in as staff on the same origin as the widget iframe.
function connectVisitorSocketClient(serverPort, widgetSessionToken, cookieHeader = null) {
  const socketClient = createSocketClient(`http://localhost:${serverPort}`, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    auth: { widgetSessionToken },
    extraHeaders: cookieHeader ? { Cookie: cookieHeader } : {},
  })
  return new Promise((resolve, reject) => {
    socketClient.once('connect', () => resolve(socketClient))
    socketClient.once('connect_error', (error) => {
      socketClient.close()
      reject(error)
    })
  })
}

function startVisitorSession(widgetKey) {
  return startVisitorConversation(app, { widgetKey })
}

async function widgetKeyForBusiness(businessId) {
  const keyResult = await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [businessId])
  return keyResult.rows[0].widget_key
}

describe('website visitor sockets', () => {
  it('rejects a visitor connection with an unknown widget session token', async () => {
    await expect(connectVisitorSocketClient(serverPort, 'not-a-real-token')).rejects.toThrow(
      'Your chat session has ended. Start a new chat.',
    )
  })

  it('places the visitor in their own conversation room and delivers agent replies live', async () => {
    const { cookieHeader: staffCookieHeader, businessId } = await signUpBusinessOwner({
      businessName: 'Visitor Socket Shop',
      email: 'owner@visitor-socket-shop.test',
    })
    const widgetKey = await widgetKeyForBusiness(businessId)
    const { sessionToken, conversation } = await startVisitorSession(widgetKey)

    const visitorSocketClient = await connectVisitorSocketClient(serverPort, sessionToken)
    const replyReceivedPromise = new Promise((resolve) => {
      visitorSocketClient.once(MESSAGE_CREATED_EVENT, resolve)
    })

    const replyResponse = await sendApprovedStaffReply(app, { cookieHeader: staffCookieHeader, conversationId: conversation.id, body: 'Thanks for waiting, here is your answer' })
    expect(replyResponse.status).toBe(201)

    const receivedEvent = await replyReceivedPromise
    expect(receivedEvent.conversationId).toBe(conversation.id)
    expect(receivedEvent.message.body).toBe('Thanks for waiting, here is your answer')
    visitorSocketClient.close()
  })

  it('moves an open visitor socket into the conversation its first message creates (#167)', async () => {
    const { cookieHeader: staffCookieHeader, businessId } = await signUpBusinessOwner({
      businessName: 'First Message Shop',
      email: 'owner@first-message-shop.test',
    })
    const startResponse = await request(app)
      .post('/api/widget/sessions')
      .send({ widgetKey: await widgetKeyForBusiness(businessId) })
    const { sessionToken } = startResponse.body
    const staffSocketClient = await connectSocketClient(serverPort, staffCookieHeader)
    const visitorSocketClient = await connectVisitorSocketClient(serverPort, sessionToken)
    try {
      const inboxEventPromise = new Promise((resolve) => staffSocketClient.once('conversation:created', resolve))
      const ownMessagePromise = new Promise((resolve) => visitorSocketClient.once(MESSAGE_CREATED_EVENT, resolve))
      const { message } = (await postVisitorMessage(app, { sessionToken, body: 'Do you ship to Spain?' })).body

      const inboxEvent = await inboxEventPromise
      expect(inboxEvent.conversation.id).toBe(message.conversationId)
      expect(inboxEvent.conversation.lastMessage.preview).toBe('Do you ship to Spain?')
      expect((await ownMessagePromise).message.id).toBe(message.id)

      const replyPromise = new Promise((resolve) => visitorSocketClient.once(MESSAGE_CREATED_EVENT, resolve))
      await sendApprovedStaffReply(app, { cookieHeader: staffCookieHeader, conversationId: message.conversationId, body: 'Yes, we do' })
      expect((await replyPromise).message.body).toBe('Yes, we do')
    } finally {
      visitorSocketClient.close()
      staffSocketClient.close()
    }
  })

  it('hides the agent sender id from the visitor who receives an agent reply', async () => {
    const { cookieHeader: staffCookieHeader, businessId } = await signUpBusinessOwner({
      businessName: 'Visitor Sender Shop',
      email: 'owner@visitor-sender-shop.test',
    })
    const widgetKey = await widgetKeyForBusiness(businessId)
    const { sessionToken, conversation } = await startVisitorSession(widgetKey)

    const visitorSocketClient = await connectVisitorSocketClient(serverPort, sessionToken)
    try {
      const replyReceivedPromise = new Promise((resolve) => {
        visitorSocketClient.once(MESSAGE_CREATED_EVENT, resolve)
      })

      const replyResponse = await sendApprovedStaffReply(app, { cookieHeader: staffCookieHeader, conversationId: conversation.id, body: 'The visitor should not see which agent sent this' })
      expect(replyResponse.status).toBe(201)

      const receivedEvent = await replyReceivedPromise
      expect(receivedEvent.message.body).toBe('The visitor should not see which agent sent this')
      expect(receivedEvent.message).not.toHaveProperty('senderId')
    } finally {
      visitorSocketClient.close()
    }
  })

  it('treats a socket with a widget token as a visitor even when the browser also sends a staff cookie', async () => {
    const { cookieHeader: staffCookieHeader, businessId } = await signUpBusinessOwner({
      businessName: 'Same Browser Shop',
      email: 'owner@same-browser-shop.test',
    })
    const widgetKey = await widgetKeyForBusiness(businessId)
    const { sessionToken, conversation } = await startVisitorSession(widgetKey)

    const visitorSocketClient = await connectVisitorSocketClient(serverPort, sessionToken, staffCookieHeader)
    const visitorInboxEvents = []
    visitorSocketClient.on('conversation:updated', (event) => visitorInboxEvents.push(event))
    const replyReceivedPromise = new Promise((resolve) => {
      visitorSocketClient.once(MESSAGE_CREATED_EVENT, resolve)
    })

    const replyResponse = await sendApprovedStaffReply(app, { cookieHeader: staffCookieHeader, conversationId: conversation.id, body: 'Reply while the agent is signed in in the same browser' })
    expect(replyResponse.status).toBe(201)

    const receivedEvent = await replyReceivedPromise
    expect(receivedEvent.message.body).toBe('Reply while the agent is signed in in the same browser')
    // It is a visitor socket, so it must not be in the business room.
    expect(visitorInboxEvents).toEqual([])
    visitorSocketClient.close()
  })

  it('refuses a visitor who asks to join another conversation', async () => {
    const { businessId } = await signUpBusinessOwner({
      businessName: 'Nosy Visitor Shop',
      email: 'owner@nosy-visitor-shop.test',
    })
    const widgetKey = await widgetKeyForBusiness(businessId)
    const { sessionToken } = await startVisitorSession(widgetKey)
    const otherConversationId = await insertConversationForBusiness(businessId, 'Someone Else')

    const visitorSocketClient = await connectVisitorSocketClient(serverPort, sessionToken)
    const acknowledgement = await emitWithAcknowledgement(visitorSocketClient, CONVERSATION_JOIN_EVENT, {
      conversationId: otherConversationId,
    })
    expect(acknowledgement).toEqual({ isSuccessful: false, error: 'Conversation not found.' })
    visitorSocketClient.close()
  })

  it('delivers a visitor message to the staff socket that joined the conversation', async () => {
    const { cookieHeader: staffCookieHeader, businessId } = await signUpBusinessOwner({
      businessName: 'Staff Hears Shop',
      email: 'owner@staff-hears-shop.test',
    })
    const widgetKey = await widgetKeyForBusiness(businessId)
    const { sessionToken, conversation } = await startVisitorSession(widgetKey)

    const staffSocketClient = await connectSocketClient(serverPort, staffCookieHeader)
    await emitWithAcknowledgement(staffSocketClient, CONVERSATION_JOIN_EVENT, { conversationId: conversation.id })
    const messageReceivedPromise = new Promise((resolve) => {
      staffSocketClient.once(MESSAGE_CREATED_EVENT, resolve)
    })

    const visitorPostResponse = await request(app)
      .post('/api/widget/messages')
      .set('Authorization', `Bearer ${sessionToken}`)
      .send({ body: 'Hello, I need help' })
    expect(visitorPostResponse.status).toBe(201)

    const receivedEvent = await messageReceivedPromise
    expect(receivedEvent.message.senderType).toBe('customer')
    expect(receivedEvent.message.body).toBe('Hello, I need help')
    staffSocketClient.close()
  })
})

const CONVERSATION_CREATED_EVENT = 'conversation:created'
const CONVERSATION_UPDATED_EVENT = 'conversation:updated'

// Resolves with the first event of this name that matches the predicate. Attach it before the action.
function waitForEvent(socketClient, eventName, isMatchingEvent = () => true) {
  return new Promise((resolve) => {
    const listener = (event) => {
      if (isMatchingEvent(event)) {
        socketClient.off(eventName, listener)
        resolve(event)
      }
    }
    socketClient.on(eventName, listener)
  })
}

describe('business inbox events', () => {
  it('tells the business staff when a staff member creates a conversation, and no other business', async () => {
    const { cookieHeader: staffCookieHeader } = await signUpBusinessOwner({
      businessName: 'Created Shop',
      email: 'owner@created-shop.test',
    })
    const { cookieHeader: bystanderCookieHeader } = await signUpBusinessOwner({
      businessName: 'Created Bystander Shop',
      email: 'owner@created-bystander.test',
    })

    const inboxSocketClient = await connectSocketClient(serverPort, staffCookieHeader)
    const bystanderSocketClient = await connectSocketClient(serverPort, bystanderCookieHeader)
    const bystanderEvents = []
    bystanderSocketClient.on(CONVERSATION_CREATED_EVENT, (event) => bystanderEvents.push(event))

    const createdEventPromise = waitForEvent(inboxSocketClient, CONVERSATION_CREATED_EVENT)
    const createResponse = await request(app)
      .post('/api/conversations')
      .set('Cookie', staffCookieHeader)
      .send({ customer: { name: 'Inbox Customer' } })
    expect(createResponse.status).toBe(201)

    const createdEvent = await createdEventPromise
    expect(createdEvent.conversation).toEqual(createResponse.body.conversation)
    expect(createdEvent.conversation.customerName).toBe('Inbox Customer')

    expect(bystanderEvents).toEqual([])
    inboxSocketClient.close()
    bystanderSocketClient.close()
  })

  it('tells the business staff when a conversation is updated, without the socket joining its room', async () => {
    const { cookieHeader: staffCookieHeader, businessId } = await signUpBusinessOwner({
      businessName: 'Updated Shop',
      email: 'owner@updated-shop.test',
    })
    const conversationId = await insertConversationForBusiness(businessId, 'Update Customer')

    const inboxSocketClient = await connectSocketClient(serverPort, staffCookieHeader)
    const updatedEventPromise = waitForEvent(
      inboxSocketClient,
      CONVERSATION_UPDATED_EVENT,
      (event) => event.conversation.id === conversationId,
    )
    const patchResponse = await request(app)
      .patch(`/api/conversations/${conversationId}`)
      .set('Cookie', staffCookieHeader)
      .send({ status: 'resolved' })
    expect(patchResponse.status).toBe(200)

    const updatedEvent = await updatedEventPromise
    expect(updatedEvent.conversation).toEqual(patchResponse.body.conversation)
    expect(updatedEvent.conversation.status).toBe('resolved')
    inboxSocketClient.close()
  })

  it('tells the business staff when a staff message moves a conversation in the inbox', async () => {
    const { cookieHeader: staffCookieHeader, businessId } = await signUpBusinessOwner({
      businessName: 'Inbox Message Shop',
      email: 'owner@inbox-message-shop.test',
    })
    const conversationId = await insertConversationForBusiness(businessId, 'Inbox Message Customer')

    const inboxSocketClient = await connectSocketClient(serverPort, staffCookieHeader)
    const updatedEventPromise = waitForEvent(
      inboxSocketClient,
      CONVERSATION_UPDATED_EVENT,
      (event) => event.conversation.id === conversationId,
    )
    const postResponse = await sendApprovedStaffReply(app, { cookieHeader: staffCookieHeader, conversationId: conversationId, body: 'Checking in' })
    expect(postResponse.status).toBe(201)

    const updatedEvent = await updatedEventPromise
    expect(updatedEvent.conversation.lastMessageAt).not.toBeNull()
    inboxSocketClient.close()
  })

  it('tells the business staff when a visitor starts a chat, and the visitor hears no inbox events', async () => {
    const { cookieHeader: staffCookieHeader, businessId } = await signUpBusinessOwner({
      businessName: 'Visitor Inbox Shop',
      email: 'owner@visitor-inbox-shop.test',
    })
    const widgetKey = await widgetKeyForBusiness(businessId)

    const inboxSocketClient = await connectSocketClient(serverPort, staffCookieHeader)
    const createdEventPromise = waitForEvent(inboxSocketClient, CONVERSATION_CREATED_EVENT)
    const { sessionToken, conversation } = await startVisitorSession(widgetKey)

    const createdEvent = await createdEventPromise
    expect(createdEvent.conversation.id).toBe(conversation.id)

    // The visitor's socket must not be in the business room: a staff action afterwards reaches only staff.
    const visitorSocketClient = await connectVisitorSocketClient(serverPort, sessionToken)
    const visitorEvents = []
    visitorSocketClient.on(CONVERSATION_UPDATED_EVENT, (event) => visitorEvents.push(event))
    visitorSocketClient.on(CONVERSATION_CREATED_EVENT, (event) => visitorEvents.push(event))
    const staffUpdatedPromise = waitForEvent(inboxSocketClient, CONVERSATION_UPDATED_EVENT)
    const patchResponse = await request(app)
      .patch(`/api/conversations/${conversation.id}`)
      .set('Cookie', staffCookieHeader)
      .send({ status: 'pending' })
    expect(patchResponse.status).toBe(200)
    await staffUpdatedPromise

    expect(visitorEvents).toEqual([])
    inboxSocketClient.close()
    visitorSocketClient.close()
  })

  it('tells only the business staff when a customer is deleted, without any customer details (#193)', async () => {
    const owner = await signUpBusinessOwner({ businessName: 'Erase Shop', email: 'owner@erase-shop.test' })
    const other = await signUpBusinessOwner({ businessName: 'Bystander Shop', email: 'owner@bystander-shop.test' })
    const { conversation } = await startVisitorSession(await widgetKeyForBusiness(owner.businessId))
    const conversationResponse = await request(app)
      .get(`/api/conversations/${conversation.id}`)
      .set('Cookie', owner.cookieHeader)
    const { customerId, customerName } = conversationResponse.body.conversation
    const inboxSocketClient = await connectSocketClient(serverPort, owner.cookieHeader)
    const otherSocketClient = await connectSocketClient(serverPort, other.cookieHeader)
    const otherEvents = []
    otherSocketClient.onAny((eventName) => otherEvents.push(eventName))
    const deletedEventPromise = waitForEvent(inboxSocketClient, CONVERSATION_DELETED_EVENT)

    const response = await request(app)
      .delete(`/api/customers/${customerId}`)
      .set('Cookie', owner.cookieHeader)
      .send({ customerName })

    expect(response.status).toBe(200)
    expect(await deletedEventPromise).toEqual({ conversationId: conversation.id })
    expect(otherEvents).toEqual([])
    inboxSocketClient.close()
    otherSocketClient.close()
  })

  it('tells the business staff when a visitor message reopens a resolved conversation', async () => {
    const { cookieHeader: staffCookieHeader, businessId } = await signUpBusinessOwner({
      businessName: 'Reopen Shop',
      email: 'owner@reopen-shop.test',
    })
    const widgetKey = await widgetKeyForBusiness(businessId)
    const { sessionToken, conversation } = await startVisitorSession(widgetKey)
    await request(app)
      .patch(`/api/conversations/${conversation.id}`)
      .set('Cookie', staffCookieHeader)
      .send({ status: 'resolved' })

    const inboxSocketClient = await connectSocketClient(serverPort, staffCookieHeader)
    const reopenedEventPromise = waitForEvent(
      inboxSocketClient,
      CONVERSATION_UPDATED_EVENT,
      (event) => event.conversation.id === conversation.id && event.conversation.status === 'open',
    )
    const visitorPostResponse = await request(app)
      .post('/api/widget/messages')
      .set('Authorization', `Bearer ${sessionToken}`)
      .send({ body: 'Me again' })
    expect(visitorPostResponse.status).toBe(201)

    const reopenedEvent = await reopenedEventPromise
    expect(reopenedEvent.conversation.status).toBe('open')
    inboxSocketClient.close()
  })
})

// Resolves with the disconnect reason, or 'still connected' after the timeout.
function waitForDisconnect(socketClient, timeoutMilliseconds = 2_000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve('still connected'), timeoutMilliseconds)
    socketClient.once('disconnect', (reason) => {
      clearTimeout(timer)
      resolve(reason)
    })
  })
}

describe('ending sessions closes live sockets (#147)', () => {
  it('signing out closes that session\'s socket, and not the same user\'s other session', async () => {
    const owner = await signUpBusinessOwner({ businessName: 'Two Tabs', email: 'owner@two-tabs.test' })
    const signInResponse = await request(app)
      .post('/api/authentication/sign-in')
      .send({ email: 'owner@two-tabs.test', password: 'correct-horse-battery' })
    const otherCookieHeader = extractSessionCookieHeader(signInResponse)
    const signedOutSocket = await connectSocketClient(serverPort, owner.cookieHeader)
    const otherSocket = await connectSocketClient(serverPort, otherCookieHeader)
    // Listen first: the server closes the socket while the HTTP call is still answering.
    const signedOutDisconnect = waitForDisconnect(signedOutSocket)

    const signOutResponse = await request(app).post('/api/authentication/sign-out').set('Cookie', owner.cookieHeader)
    expect(signOutResponse.status).toBe(204)

    expect(await signedOutDisconnect).toBe('io server disconnect')
    expect(await waitForDisconnect(otherSocket, 300)).toBe('still connected')
    otherSocket.close()
  })

  it('removing a staff member closes their sockets at once', async () => {
    const owner = await signUpBusinessOwner({ businessName: 'Removal', email: 'owner@removal.test' })
    const agent = await insertStaffMemberWithSession(owner.businessId, { role: 'agent', email: 'agent@removal.test' })
    const agentSocket = await connectSocketClient(serverPort, agent.cookieHeader)
    const agentDisconnect = waitForDisconnect(agentSocket, 1_000)

    const removeResponse = await request(app).delete(`/api/users/${agent.userId}`).set('Cookie', owner.cookieHeader)
    expect(removeResponse.status).toBe(204)
    expect(await agentDisconnect).toBe('io server disconnect')
  })

  it('changing a staff member\'s role closes their sockets', async () => {
    const owner = await signUpBusinessOwner({ businessName: 'Promotion', email: 'owner@promotion.test' })
    const agent = await insertStaffMemberWithSession(owner.businessId, { role: 'agent', email: 'agent@promotion.test' })
    const agentSocket = await connectSocketClient(serverPort, agent.cookieHeader)
    const agentDisconnect = waitForDisconnect(agentSocket, 1_000)

    const roleResponse = await request(app)
      .patch(`/api/users/${agent.userId}`)
      .set('Cookie', owner.cookieHeader)
      .send({ role: 'admin' })
    expect(roleResponse.status).toBe(200)
    expect(await agentDisconnect).toBe('io server disconnect')
  })

  it('drops the socket of a session that expired, within the check interval', async () => {
    const owner = await signUpBusinessOwner({ businessName: 'Expiry', email: 'owner@expiry.test' })
    const ownerSocket = await connectSocketClient(serverPort, owner.cookieHeader)

    await pool.query(`UPDATE sessions SET created_at = now() - interval '1 hour', expires_at = now() - interval '1 second' WHERE user_id = $1`, [owner.userId])
    expect(await waitForDisconnect(ownerSocket, TEST_SESSION_CHECK_INTERVAL_MILLISECONDS * 5)).toBe('io server disconnect')
  })

  it('refuses to join a conversation once the session is gone, and closes the socket', async () => {
    const owner = await signUpBusinessOwner({ businessName: 'Late Join', email: 'owner@late-join.test' })
    const conversationId = await insertConversationForBusiness(owner.businessId, 'Riley')
    // Its own gateway with the normal check interval (60 s). With the short interval of the shared one, the periodic
    // check could close the socket before the join request was answered, and the test then waited forever.
    const slowCheckHttpServer = createServer()
    const slowCheckSocketServer = createSocketGateway(slowCheckHttpServer)
    await new Promise((resolve) => slowCheckHttpServer.listen(0, resolve))
    try {
      const ownerSocket = await connectSocketClient(slowCheckHttpServer.address().port, owner.cookieHeader)
      const disconnected = waitForDisconnect(ownerSocket)

      await pool.query('DELETE FROM sessions WHERE user_id = $1', [owner.userId])
      const acknowledgement = await emitWithAcknowledgement(ownerSocket, CONVERSATION_JOIN_EVENT, { conversationId })
      expect(acknowledgement).toEqual({ isSuccessful: false, error: 'Your session has ended. Please sign in again.' })
      expect(await disconnected).toBe('io server disconnect')
    } finally {
      await slowCheckSocketServer.close()
    }
  })

  it('drops a visitor socket whose widget session expired', async () => {
    const owner = await signUpBusinessOwner({ businessName: 'Widget Expiry', email: 'owner@widget-expiry.test' })
    const keyResult = await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [owner.businessId])
    const startResponse = await request(app).post('/api/widget/sessions').send({ widgetKey: keyResult.rows[0].widget_key })
    const visitorSocket = createSocketClient(`http://localhost:${serverPort}`, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      auth: { widgetSessionToken: startResponse.body.sessionToken },
    })
    await new Promise((resolve) => visitorSocket.once('connect', resolve))

    await pool.query(`UPDATE widget_sessions SET created_at = now() - interval '1 hour', expires_at = now() - interval '1 second' WHERE business_id = $1`, [
      owner.businessId,
    ])
    expect(await waitForDisconnect(visitorSocket, TEST_SESSION_CHECK_INTERVAL_MILLISECONDS * 5)).toBe('io server disconnect')
  })
})
