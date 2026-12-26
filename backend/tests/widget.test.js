import request from 'supertest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { jest } from '@jest/globals'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { ApplicationError } from '../src/utils/applicationError.js'
import { createMaintenanceQueue } from '../src/jobs/maintenanceJob.js'
import { noopRealtimePublisher } from '../src/realtime/realtimePublisher.js'
import { getWidgetConversationWithRecentMessages } from '../src/services/widgetSessionService.js'
import {
  prepareTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
} from './helpers/databaseTestHelper.js'
import { sendApprovedStaffReply } from './helpers/draftTestHelper.js'
import { FIRST_VISITOR_MESSAGE, postVisitorMessage, startVisitorConversation } from './helpers/widgetTestHelper.js'

const WIDGET_SESSIONS_PATH = '/api/widget/sessions'
const UNKNOWN_WIDGET_KEY = 'wk_00000000000000000000000000000000'
const SEED_FILE_PATH = fileURLToPath(new URL('../db/seed.sql', import.meta.url))

async function signUpBusinessAndReadWidgetKey({ businessName, email }) {
  const signUpResponse = await request(app)
    .post('/api/authentication/sign-up')
    .send({ businessName, name: 'Owner', email, password: 'correct-horse-battery' })
  const businessId = signUpResponse.body.business.id
  const keyResult = await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [businessId])
  return { businessId, widgetKey: keyResult.rows[0].widget_key }
}

function hashToken(sessionToken) {
  return createHash('sha256').update(sessionToken).digest('hex')
}

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
})

afterAll(async () => {
  await closeTestDatabase()
})

describe('POST /api/widget/sessions', () => {
  it('starts a session without creating a customer or a conversation (#167)', async () => {
    const { widgetKey } = await signUpBusinessAndReadWidgetKey({
      businessName: 'Widget Shop',
      email: 'owner@widget-shop.test',
    })

    const response = await request(app)
      .post(WIDGET_SESSIONS_PATH)
      .send({ widgetKey, name: 'Visitor Ada', email: 'Ada@Example.com' })

    expect(response.status).toBe(201)
    expect(response.body).toEqual({ sessionToken: expect.any(String), business: { name: 'Widget Shop' } })
    const counts = await pool.query(
      'SELECT (SELECT count(*)::int FROM customers) AS customers, (SELECT count(*)::int FROM conversations) AS conversations',
    )
    expect(counts.rows[0]).toEqual({ customers: 0, conversations: 0 })
  })

  it('stores only the SHA-256 hash of the token, never the raw token', async () => {
    const { widgetKey } = await signUpBusinessAndReadWidgetKey({
      businessName: 'Hash Shop',
      email: 'owner@hash-shop.test',
    })

    const response = await request(app).post(WIDGET_SESSIONS_PATH).send({ widgetKey })
    const storedRows = (await pool.query('SELECT token_hash, expires_at > now() AS is_live FROM widget_sessions')).rows

    expect(storedRows).toHaveLength(1)
    expect(storedRows[0].token_hash).toBe(hashToken(response.body.sessionToken))
    expect(storedRows[0].token_hash).not.toBe(response.body.sessionToken)
    expect(storedRows[0].is_live).toBe(true)
  })

  // The widget email is self-asserted and unverified (#51), so a session must never be linked to an
  // existing customer by email. Each session gets its own customer, even with the same email.
  it('gives each session its own customer even when two visitors give the same email', async () => {
    const { widgetKey } = await signUpBusinessAndReadWidgetKey({
      businessName: 'Same Email Shop',
      email: 'owner@same-email-shop.test',
    })

    await startVisitorConversation(app, { widgetKey, email: 'ada@example.com' })
    await startVisitorConversation(app, { widgetKey, email: 'ada@example.com' })

    const customers = await pool.query('SELECT DISTINCT id FROM customers WHERE email = $1', ['ada@example.com'])
    expect(customers.rows).toHaveLength(2)
  })

  it('returns 401 for a well-formed widget key that matches no business', async () => {
    const response = await request(app).post(WIDGET_SESSIONS_PATH).send({ widgetKey: UNKNOWN_WIDGET_KEY })
    expect(response.status).toBe(401)
    expect(response.body.error).toBe('The widget key is not valid.')
  })

  it('accepts the widget key of the seeded Acme Shoes demo business', async () => {
    await pool.query(readFileSync(SEED_FILE_PATH, 'utf8'))
    const keyResult = await pool.query(`SELECT widget_key FROM businesses WHERE slug = 'acme-shoes'`)

    const response = await request(app).post(WIDGET_SESSIONS_PATH).send({ widgetKey: keyResult.rows[0].widget_key })

    expect(response.status).toBe(201)
  })

  it('moves a database seeded with the old malformed demo key to the valid key', async () => {
    await pool.query(
      `INSERT INTO businesses (name, slug, widget_key) VALUES ('Acme Shoes', 'acme-shoes', 'wk_acme_demo_local_only')`,
    )
    await pool.query(readFileSync(SEED_FILE_PATH, 'utf8'))
    const keyResult = await pool.query(`SELECT widget_key FROM businesses WHERE slug = 'acme-shoes'`)

    expect(keyResult.rows[0].widget_key).toMatch(/^wk_[0-9a-f]{32}$/)
  })

  it('returns 400 for a malformed widget key', async () => {
    const response = await request(app).post(WIDGET_SESSIONS_PATH).send({ widgetKey: 'not-a-key' })
    expect(response.status).toBe(400)
    expect(response.body.error).toBe('widgetKey is required and must be a valid widget key.')
  })

  it('returns 400 for an invalid visitor email', async () => {
    const { widgetKey } = await signUpBusinessAndReadWidgetKey({
      businessName: 'Email Check Shop',
      email: 'owner@email-check-shop.test',
    })
    const response = await request(app)
      .post(WIDGET_SESSIONS_PATH)
      .send({ widgetKey, email: 'not-an-email' })
    expect(response.status).toBe(400)
    expect(response.body.error).toBe('email must be a valid email when given.')
  })

  it('answers the browser preflight from any origin, without credentials', async () => {
    const response = await request(app)
      .options(WIDGET_SESSIONS_PATH)
      .set('Origin', 'https://customer-store.example')
      .set('Access-Control-Request-Method', 'POST')

    expect(response.headers['access-control-allow-origin']).toBe('https://customer-store.example')
    expect(response.headers['access-control-allow-credentials']).toBeUndefined()
  })
})

async function signUpStaffCookieAndWidgetKey({ businessName, email }) {
  const signUpResponse = await request(app)
    .post('/api/authentication/sign-up')
    .send({ businessName, name: 'Owner', email, password: 'correct-horse-battery' })
  const setCookies = signUpResponse.headers['set-cookie'] ?? []
  const staffCookieHeader = setCookies.find((header) => header.startsWith('zenvyro_session=')).split(';')[0]
  const keyResult = await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [
    signUpResponse.body.business.id,
  ])
  return { staffCookieHeader, widgetKey: keyResult.rows[0].widget_key }
}

describe('GET /api/widget/session', () => {
  it('returns no conversation and no messages before the first message', async () => {
    const { widgetKey } = await signUpStaffCookieAndWidgetKey({
      businessName: 'Quiet Shop',
      email: 'owner@quiet-shop.test',
    })
    const { sessionToken } = (await request(app).post(WIDGET_SESSIONS_PATH).send({ widgetKey })).body

    const response = await request(app).get('/api/widget/session').set('Authorization', `Bearer ${sessionToken}`)

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ business: { name: 'Quiet Shop' }, conversation: null, messages: [] })
  })

  it('returns the visitor conversation and messages, without agent or sender ids', async () => {
    const { staffCookieHeader, widgetKey } = await signUpStaffCookieAndWidgetKey({
      businessName: 'Read Session Shop',
      email: 'owner@read-session-shop.test',
    })
    const { sessionToken, conversation } = await startVisitorConversation(app, { widgetKey })

    await sendApprovedStaffReply(app, { cookieHeader: staffCookieHeader, conversationId: conversation.id, body: 'Hi, how can I help?' })

    const response = await request(app)
      .get('/api/widget/session')
      .set('Authorization', `Bearer ${sessionToken}`)

    expect(response.status).toBe(200)
    expect(response.body.business).toEqual({ name: 'Read Session Shop' })
    expect(response.body.conversation).toEqual({
      id: conversation.id,
      status: 'open',
      createdAt: expect.any(String),
    })
    expect(response.body.messages).toHaveLength(2)
    expect(response.body.messages[1]).toEqual({
      id: expect.any(String),
      conversationId: conversation.id,
      senderType: 'agent',
      body: 'Hi, how can I help?',
      sequenceNumber: 2,
      createdAt: expect.any(String),
    })
    expect(response.body.conversation.assignedAgentId).toBeUndefined()
    expect(response.body.messages[1].senderId).toBeUndefined()
  })

  it('returns 401 without a bearer token', async () => {
    const response = await request(app).get('/api/widget/session')
    expect(response.status).toBe(401)
    expect(response.body.error).toBe('Start a chat session first.')
  })

  it('returns 401 for an unknown token', async () => {
    const response = await request(app)
      .get('/api/widget/session')
      .set('Authorization', 'Bearer not-a-real-token')
    expect(response.status).toBe(401)
    expect(response.body.error).toBe('Your chat session has ended. Start a new chat.')
  })

  it('returns 401 for an expired widget session', async () => {
    const { widgetKey } = await signUpStaffCookieAndWidgetKey({
      businessName: 'Expired Session Shop',
      email: 'owner@expired-session-shop.test',
    })
    const startResponse = await request(app).post(WIDGET_SESSIONS_PATH).send({ widgetKey })
    await pool.query(`UPDATE widget_sessions SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day'`)

    const response = await request(app)
      .get('/api/widget/session')
      .set('Authorization', `Bearer ${startResponse.body.sessionToken}`)
    expect(response.status).toBe(401)
  })

  // Deleting a conversation cascades to its sessions, so over HTTP this is only reachable in a race between the
  // session check and the read. The service is called directly with a session whose conversation is gone.
  it('answers 404 instead of 500 when the session conversation no longer exists', async () => {
    const { businessId, widgetKey } = await signUpBusinessAndReadWidgetKey({
      businessName: 'Vanished Shop',
      email: 'owner@vanished-shop.test',
    })
    const { conversation } = await startVisitorConversation(app, { widgetKey })
    const sessionResult = await pool.query(
      `SELECT widget_sessions.business_id, widget_sessions.customer_id, widget_sessions.conversation_id,
              businesses.name AS business_name
       FROM widget_sessions JOIN businesses ON businesses.id = widget_sessions.business_id
       WHERE widget_sessions.business_id = $1`,
      [businessId],
    )
    const widgetSession = sessionResult.rows[0]
    await pool.query('DELETE FROM conversations WHERE id = $1', [conversation.id])

    const failure = await getWidgetConversationWithRecentMessages({ widgetSession }).catch((error) => error)
    expect(failure).toBeInstanceOf(ApplicationError)
    expect(failure.statusCode).toBe(404)
    expect(failure.message).toBe('Conversation not found.')
  })

  it('does not accept the staff session cookie in place of a widget token', async () => {
    const { staffCookieHeader } = await signUpStaffCookieAndWidgetKey({
      businessName: 'Cookie Only Shop',
      email: 'owner@cookie-only-shop.test',
    })
    const response = await request(app).get('/api/widget/session').set('Cookie', staffCookieHeader)
    expect(response.status).toBe(401)
  })
})

describe('GET /api/widget/messages (#193)', () => {
  function listMessagesAfter(sessionToken, query) {
    return request(app).get('/api/widget/messages').query(query).set('Authorization', `Bearer ${sessionToken}`)
  }

  it('returns only what the visitor missed, without sender ids', async () => {
    const { staffCookieHeader, widgetKey } = await signUpStaffCookieAndWidgetKey({
      businessName: 'Catch Up Shop',
      email: 'owner@catch-up-shop.test',
    })
    const { sessionToken, message, conversation } = await startVisitorConversation(app, { widgetKey })
    const other = await startVisitorConversation(app, { widgetKey, body: 'Another visitor' })
    await sendApprovedStaffReply(app, { cookieHeader: staffCookieHeader, conversationId: conversation.id, body: 'Missed reply' })

    const response = await listMessagesAfter(sessionToken, { afterSequence: message.sequenceNumber })

    expect(response.status).toBe(200)
    expect(response.body.nextAfterSequence).toBeNull()
    expect(response.body.messages.map(({ body, sequenceNumber }) => [body, sequenceNumber])).toEqual([['Missed reply', 2]])
    expect(response.body.messages[0].senderId).toBeUndefined()
    // Each conversation counts from 1.
    expect(other.message.sequenceNumber).toBe(1)
  })

  it('is empty before the first message, and refuses a missing token or number', async () => {
    const { widgetKey } = await signUpStaffCookieAndWidgetKey({ businessName: 'New Shop', email: 'owner@new-shop.test' })
    const { sessionToken } = (await request(app).post(WIDGET_SESSIONS_PATH).send({ widgetKey })).body

    const emptyResponse = await listMessagesAfter(sessionToken, { afterSequence: 0 })
    expect(emptyResponse.body).toEqual({ messages: [], nextAfterSequence: null })
    expect((await listMessagesAfter(sessionToken, {})).status).toBe(400)
    expect((await listMessagesAfter('unknown', { afterSequence: 0 })).status).toBe(401)
  })
})

describe('the first visitor message (#167)', () => {
  it('creates the customer and the conversation with what the visitor gave in the form', async () => {
    const { staffCookieHeader, widgetKey } = await signUpStaffCookieAndWidgetKey({
      businessName: 'First Message Shop',
      email: 'owner@first-message-shop.test',
    })
    const { conversation } = await startVisitorConversation(app, { widgetKey, name: 'Visitor Ada', email: 'Ada@Example.com' })

    const inbox = await request(app).get('/api/conversations').set('Cookie', staffCookieHeader)
    expect(inbox.body.conversations).toHaveLength(1)
    expect(inbox.body.conversations[0]).toMatchObject({
      id: conversation.id,
      customerName: 'Visitor Ada',
      customerEmail: 'ada@example.com',
    })
    const session = (await pool.query('SELECT * FROM widget_sessions')).rows[0]
    expect(session).toMatchObject({ conversation_id: conversation.id, visitor_name: null, visitor_email: null })
  })

  it('uses a default visitor name when none is given', async () => {
    const { widgetKey } = await signUpBusinessAndReadWidgetKey({
      businessName: 'Default Name Shop',
      email: 'owner@default-name-shop.test',
    })
    await startVisitorConversation(app, { widgetKey })
    expect((await pool.query('SELECT name FROM customers')).rows).toEqual([{ name: 'Website visitor' }])
  })

  it('creates one conversation when several first messages arrive together', async () => {
    const { widgetKey } = await signUpBusinessAndReadWidgetKey({
      businessName: 'Double Click Shop',
      email: 'owner@double-click-shop.test',
    })
    const { sessionToken } = (await request(app).post(WIDGET_SESSIONS_PATH).send({ widgetKey })).body

    const responses = await Promise.all(
      ['One', 'Two', 'Three'].map((body) => postVisitorMessage(app, { sessionToken, body })),
    )

    expect(responses.map((response) => response.status)).toEqual([201, 201, 201])
    expect(new Set(responses.map((response) => response.body.message.conversationId)).size).toBe(1)
    const counts = await pool.query(
      `SELECT (SELECT count(*)::int FROM customers) AS customers, (SELECT count(*)::int FROM conversations) AS conversations,
              (SELECT count(*)::int FROM messages) AS messages`,
    )
    expect(counts.rows[0]).toEqual({ customers: 1, conversations: 1, messages: 3 })
  })

  it('saves a retried first message once', async () => {
    const { widgetKey } = await signUpBusinessAndReadWidgetKey({
      businessName: 'First Retry Shop',
      email: 'owner@first-retry-shop.test',
    })
    const { sessionToken } = (await request(app).post(WIDGET_SESSIONS_PATH).send({ widgetKey })).body
    const message = { sessionToken, body: 'Hello', clientMessageId: '7c9e6679-7425-40de-944b-e07fc1f90ae7' }

    const responses = await Promise.all([postVisitorMessage(app, message), postVisitorMessage(app, message)])

    expect(responses.map((response) => response.status).sort()).toEqual([200, 201])
    expect(responses[0].body.message).toEqual(responses[1].body.message)
    expect((await pool.query('SELECT id FROM messages')).rows).toHaveLength(1)
  })

  it('creates nothing when the message is not valid', async () => {
    const { widgetKey } = await signUpBusinessAndReadWidgetKey({
      businessName: 'Blank Shop',
      email: 'owner@blank-shop.test',
    })
    const { sessionToken } = (await request(app).post(WIDGET_SESSIONS_PATH).send({ widgetKey })).body
    expect((await postVisitorMessage(app, { sessionToken, body: '   ' })).status).toBe(400)
    expect((await pool.query('SELECT id FROM conversations')).rows).toHaveLength(0)
  })

  it('deletes expired sessions of visitors who never wrote, and keeps the others', async () => {
    const { widgetKey } = await signUpBusinessAndReadWidgetKey({
      businessName: 'Clean Up Shop',
      email: 'owner@clean-up-shop.test',
    })
    const start = async (name) =>
      (await request(app).post(WIDGET_SESSIONS_PATH).send({ widgetKey, name })).body.sessionToken
    const expiredToken = await start('Never Wrote')
    const liveToken = await start('Still Reading')
    const wrote = await startVisitorConversation(app, { widgetKey })
    await pool.query(
      `UPDATE widget_sessions SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day'
       WHERE token_hash = ANY($1)`,
      [[hashToken(expiredToken), hashToken(wrote.sessionToken)]],
    )

    await createMaintenanceQueue({ realtimePublisher: noopRealtimePublisher, logger: { info() {} } }).handle({})

    const left = await pool.query('SELECT token_hash FROM widget_sessions')
    expect(left.rows.map((row) => row.token_hash)).toEqual([hashToken(liveToken)])
    // The visitor who wrote is a customer now: only their expired session is gone.
    expect((await pool.query('SELECT count(*)::int AS count FROM conversations')).rows[0].count).toBe(1)
  })
})

describe('POST /api/widget/messages', () => {
  it('saves a visitor message as a customer message that staff can read', async () => {
    const { staffCookieHeader, widgetKey } = await signUpStaffCookieAndWidgetKey({
      businessName: 'Visitor Message Shop',
      email: 'owner@visitor-message-shop.test',
    })
    const { sessionToken, conversation } = await startVisitorConversation(app, { widgetKey })

    const postResponse = await request(app)
      .post('/api/widget/messages')
      .set('Authorization', `Bearer ${sessionToken}`)
      .send({ body: '  Where is my order?  ' })

    expect(postResponse.status).toBe(201)
    expect(postResponse.body.message.senderType).toBe('customer')
    expect(postResponse.body.message.body).toBe('Where is my order?')
    expect(postResponse.body.message.senderId).toBeUndefined()

    const staffListResponse = await request(app)
      .get(`/api/conversations/${conversation.id}/messages`)
      .set('Cookie', staffCookieHeader)
    expect(staffListResponse.body.messages.map((message) => message.body)).toEqual([FIRST_VISITOR_MESSAGE, 'Where is my order?'])
    expect(staffListResponse.body.messages[1].senderType).toBe('customer')
  })

  it('reopens a resolved conversation when the visitor writes again', async () => {
    const { staffCookieHeader, widgetKey } = await signUpStaffCookieAndWidgetKey({
      businessName: 'Reopen Shop',
      email: 'owner@reopen-shop.test',
    })
    const { sessionToken, conversation } = await startVisitorConversation(app, { widgetKey })

    await request(app)
      .patch(`/api/conversations/${conversation.id}`)
      .set('Cookie', staffCookieHeader)
      .send({ status: 'resolved' })

    const postResponse = await request(app)
      .post('/api/widget/messages')
      .set('Authorization', `Bearer ${sessionToken}`)
      .send({ body: 'Still need help' })
    expect(postResponse.status).toBe(201)

    const conversationResponse = await request(app)
      .get(`/api/conversations/${conversation.id}`)
      .set('Cookie', staffCookieHeader)
    expect(conversationResponse.body.conversation.status).toBe('open')
    expect(conversationResponse.body.conversation.resolvedAt).toBeNull()
  })

  it('rejects an empty message body', async () => {
    const { widgetKey } = await signUpStaffCookieAndWidgetKey({
      businessName: 'Empty Body Shop',
      email: 'owner@empty-body-shop.test',
    })
    const startResponse = await request(app).post(WIDGET_SESSIONS_PATH).send({ widgetKey })

    const response = await request(app)
      .post('/api/widget/messages')
      .set('Authorization', `Bearer ${startResponse.body.sessionToken}`)
      .send({ body: '   ' })
    expect(response.status).toBe(400)
  })

  it('answers a retried visitor message with 200 and the same message, saving it once (#34)', async () => {
    const { staffCookieHeader, widgetKey } = await signUpStaffCookieAndWidgetKey({
      businessName: 'Retry Widget Shop',
      email: 'owner@retry-widget-shop.test',
    })
    const { sessionToken, conversation } = await startVisitorConversation(app, { widgetKey })
    // Upper case on purpose: the same id must match however the client spells it.
    const payload = { body: 'Is my order late?', clientMessageId: '7C9E6679-7425-40DE-944B-E07FC1F90AE7' }
    const postOnce = () =>
      request(app).post('/api/widget/messages').set('Authorization', `Bearer ${sessionToken}`).send(payload)

    const firstResponse = await postOnce()
    const retryResponse = await postOnce()

    expect(firstResponse.status).toBe(201)
    expect(retryResponse.status).toBe(200)
    expect(retryResponse.body.message).toEqual(firstResponse.body.message)
    const staffListResponse = await request(app)
      .get(`/api/conversations/${conversation.id}/messages`)
      .set('Cookie', staffCookieHeader)
    expect(staffListResponse.body.messages).toHaveLength(2)
  })

  it('returns 401 without a bearer token', async () => {
    const response = await request(app).post('/api/widget/messages').send({ body: 'Hello' })
    expect(response.status).toBe(401)
  })
})

describe('visitor origin on the conversation', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  async function readOriginFor(country) {
    const { staffCookieHeader, widgetKey } = await signUpStaffCookieAndWidgetKey({
      businessName: 'Origin Shop',
      email: 'owner@origin-shop.test',
    })
    const { conversation } = await startVisitorConversation(app, { widgetKey, country })
    const response = await request(app).get(`/api/conversations/${conversation.id}`).set('Cookie', staffCookieHeader)
    return response.body.conversation.origin
  }

  it('stores the country the website passes on, without any network call (#154)', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch')
    expect(await readOriginFor('FR')).toMatchObject({
      status: 'detected',
      countryCode: 'FR',
      countryName: 'France',
      region: 'Europe',
      flagImageUrl: 'https://flagcdn.com/w320/fr.png',
      languages: ['French'],
      currencies: [{ code: 'EUR', name: 'Euro', symbol: '€' }],
    })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('records unavailable when there is no country, and still opens the chat', async () => {
    expect(await readOriginFor(undefined)).toMatchObject({ status: 'unavailable', countryCode: null, flagImageUrl: null })
  })

  it('records unavailable for a value that is not a country', async () => {
    expect(await readOriginFor('../evil')).toMatchObject({ status: 'unavailable', countryCode: null, flagImageUrl: null })
  })
})
