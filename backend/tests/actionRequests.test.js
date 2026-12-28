import request from 'supertest'
import { pool } from '../src/db/databasePool.js'
import { createApp } from '../src/app.js'
import { toJob } from '../src/jobs/jobQueue.js'
import { createAutopilotReplyQueue } from '../src/jobs/autopilotReplyJob.js'
import { AUTOPILOT_REPLY_QUEUE_NAME } from '../src/services/conversationStateMachine.js'
import { buildCompliantVerdict } from './helpers/draftTestHelper.js'
import { createRecordingRealtimePublisher } from './helpers/recordingRealtimePublisher.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { startVisitorConversation } from './helpers/widgetTestHelper.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'

// Action requests (#236): someone asks, a manager decides, a person does it.

const realtimePublisher = createRecordingRealtimePublisher()
const app = createApp({ realtimePublisher })
let shop
let conversationId

beforeAll(prepareTestDatabase)
beforeEach(async () => {
  await clearTestDatabase()
  shop = await createBusinessWithStaff('actions')
  await pool.query('UPDATE users SET email_verified_at = now()')
  conversationId = await startChat()
  realtimePublisher.publishedEvents.length = 0
})
afterAll(closeTestDatabase)

async function startChat(message) {
  const { rows } = await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [shop.businessId])
  const { conversation } = await startVisitorConversation(app, { widgetKey: rows[0].widget_key, ...(message ? { body: message } : {}) })
  return conversation.id
}

const send = (person, method, path, body) => request(app)[method](path).set('Cookie', person.cookieHeader).send(body)
const ask = (person, body = { kind: 'refund', details: 'Parcel lost.', orderName: '#1001' }) =>
  send(person, 'post', `/api/conversations/${conversationId}/action-requests`, body)
const askedBy = async (person) => (await ask(person).expect(201)).body.actionRequest
const step = (person, id, name, body = {}) => send(person, 'post', `/api/action-requests/${id}/${name}`, body)
const list = async (query = '') => (await send(shop.agent, 'get', `/api/action-requests${query}`).expect(200)).body
const eventTypes = async () =>
  (await pool.query("SELECT event_type, actor_type FROM conversation_events WHERE conversation_id = $1 AND event_type LIKE 'action%' ORDER BY id", [conversationId])).rows
    .map((row) => `${row.actor_type}:${row.event_type}`)
const noticeKinds = () =>
  realtimePublisher.publishedEvents.filter((event) => event.type === 'staff.notified').map((event) => [event.notification.kind, event.recipientUserId])

describe('action requests of staff', () => {
  it('go from the question to done, with every step recorded', async () => {
    const asked = await askedBy(shop.agent)
    expect(asked).toMatchObject({ kind: 'refund', orderName: '#1001', details: 'Parcel lost.', status: 'pending', isRequestedByAi: false, decidedBy: null })
    expect(asked.requestedBy.id).toBe(shop.agent.userId)

    const approved = (await step(shop.admin, asked.id, 'approve', { note: 'Full amount.' }).expect(200)).body.actionRequest
    expect(approved).toMatchObject({ status: 'approved', decisionNote: 'Full amount.', decidedBy: { id: shop.admin.userId } })
    const done = (await step(shop.agent, asked.id, 'complete').expect(200)).body.actionRequest
    expect(done).toMatchObject({ status: 'completed', completedBy: { id: shop.agent.userId } })

    expect(await eventTypes()).toEqual(['agent:action_requested', 'agent:action_approved', 'agent:action_completed'])
    const audit = await pool.query('SELECT action, actor_user_id, details FROM audit_log WHERE business_id = $1 AND target_id = $2 ORDER BY id', [shop.businessId, asked.id])
    expect(audit.rows.map((row) => row.action)).toEqual(['action_request.requested', 'action_request.approved', 'action_request.completed'])
    expect(JSON.stringify(audit.rows)).not.toContain('Parcel lost')
    expect(noticeKinds()).toEqual([['action_requested', null], ['action_approved', shop.agent.userId]])
    expect(realtimePublisher.publishedEvents.filter((event) => event.type === 'action_request.changed')).toHaveLength(3)
  })

  it('are decided by owners and admins only, and once', async () => {
    const { id } = await askedBy(shop.agent)
    await step(shop.agent, id, 'approve').expect(403)
    await step(shop.agent, id, 'reject').expect(403)
    await step(shop.agent, id, 'complete').expect(409)
    const answers = await Promise.all([step(shop.owner, id, 'approve'), step(shop.admin, id, 'reject')])
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409])
  })

  it('cannot be marked as done after a refusal', async () => {
    const { id } = await askedBy(shop.owner)
    await step(shop.owner, id, 'reject', { note: 'Outside the 30 days.' }).expect(200)
    await step(shop.owner, id, 'complete').expect(409)
    await step(shop.owner, id, 'approve').expect(409)
  })

  it('refuse a wrong body, an unknown conversation and an unknown request', async () => {
    await ask(shop.agent, { kind: 'discount', details: 'Please.' }).expect(400)
    await ask(shop.agent, { kind: 'refund', details: '  ' }).expect(400)
    await ask(shop.agent, { kind: 'refund', details: 'x'.repeat(501) }).expect(400)
    const unknownId = '11111111-1111-4111-8111-111111111111'
    await send(shop.agent, 'post', `/api/conversations/${unknownId}/action-requests`, { kind: 'refund', details: 'Lost.' }).expect(404)
    await step(shop.owner, unknownId, 'approve').expect(404)
    await send(shop.agent, 'get', '/api/action-requests?status=open').expect(400)
    await send(shop.agent, 'get', '/api/action-requests?conversationId=abc').expect(400)
  })

  it('are listed newest first, by state and by conversation, in pages', async () => {
    const first = await askedBy(shop.agent)
    const second = await askedBy(shop.agent)
    await step(shop.owner, first.id, 'approve').expect(200)
    expect((await list('?status=pending')).actionRequests.map((item) => item.id)).toEqual([second.id])
    expect((await list(`?conversationId=${conversationId}`)).actionRequests).toHaveLength(2)
    expect((await list('?conversationId=11111111-1111-4111-8111-111111111111')).actionRequests).toEqual([])

    const page = await list('?limit=1')
    expect(page.actionRequests.map((item) => item.id)).toEqual([second.id])
    const nextPage = await list(`?limit=1&cursor=${page.nextCursor}`)
    expect(nextPage.actionRequests.map((item) => item.id)).toEqual([first.id])
    expect(nextPage.nextCursor).toBeNull()
  })

  it('stay inside the business, and are part of the customer data', async () => {
    const { id } = await askedBy(shop.agent)
    const other = await createBusinessWithStaff('other-actions')
    await step(other.owner, id, 'approve').expect(404)
    await send(other.owner, 'post', `/api/conversations/${conversationId}/action-requests`, { kind: 'refund', details: 'Mine.' }).expect(404)
    expect((await send(other.owner, 'get', '/api/action-requests').expect(200)).body.actionRequests).toEqual([])

    await pool.query('DELETE FROM customers WHERE business_id = $1', [shop.businessId])
    expect((await list()).actionRequests).toEqual([])
  })
})

describe('action requests of the AI', () => {
  const generation = {
    reply: 'I have passed your request to our team, who will decide about it.',
    intent: 'refund_or_cancellation',
    needsHuman: false,
    needsHumanReason: '',
    citedArticleIds: [],
    citedRuleIds: ['rule-1'],
    sentiment: 'neutral',
    confidence: 0.9,
    language: 'en',
    requestedAction: 'refund',
    requestedActionOrder: '#1001',
  }

  // Answers the newest customer message of the conversation with a scripted generation.
  async function answer(output) {
    await pool.query("UPDATE conversations SET mode = 'ai' WHERE id = $1", [conversationId])
    const { rows } = await pool.query("SELECT id FROM messages WHERE conversation_id = $1 AND sender_type = 'customer' ORDER BY created_at DESC, id DESC LIMIT 1", [conversationId])
    const queue = createAutopilotReplyQueue({
      completeJson: async () => ({ parsedOutput: { ...generation, ...output }, aiRunId: null }),
      reviewText: async ({ text }) => buildCompliantVerdict(text),
      getActiveConfig: async () => ({
        id: null,
        snapshot: { settings: { escalationRules: [] }, rules: [{ id: 'rule-1', title: 'Refunds', description: 'A person decides.', severity: 'high', isEnabled: true }] },
      }),
      retrieveKnowledge: async () => [],
      realtimePublisher,
      logger: { error() {}, warn() {}, log() {} },
    })
    await queue.handle({
      ...toJob({ id: 1, business_id: shop.businessId, queue_name: AUTOPILOT_REPLY_QUEUE_NAME, payload: { conversationId, customerMessageId: rows[0].id } }),
      attemptCount: 1,
      maximumAttemptCount: 3,
    })
  }

  beforeEach(async () => {
    conversationId = await startChat('I want my money back for order #1001.')
    realtimePublisher.publishedEvents.length = 0
  })

  it('are made with the reply, and only ask', async () => {
    await answer()
    const [asked] = (await list()).actionRequests
    expect(asked).toMatchObject({ kind: 'refund', orderName: '#1001', details: null, status: 'pending', isRequestedByAi: true, requestedBy: null })
    expect(await eventTypes()).toEqual(['ai:action_requested'])
    expect(noticeKinds()).toEqual([['action_requested', null]])
  })

  it('are made with a hand-over too, without a second notice', async () => {
    await answer({ needsHuman: true })
    expect((await list()).actionRequests).toHaveLength(1)
    expect(noticeKinds().map(([kind]) => kind)).toEqual(['needs_person'])
  })

  it('are not repeated while one is open', async () => {
    await askedBy(shop.agent)
    await answer()
    expect((await list()).actionRequests).toHaveLength(1)
  })

  it.each([
    ['an order number nobody mentioned', '#9999'],
    ['a text instead of an order number', 'I want my money back'],
  ])('leave out %s', async (_name, requestedActionOrder) => {
    await answer({ requestedActionOrder })
    expect((await list()).actionRequests[0].orderName).toBeNull()
  })

  it('are not made for a question about refunds', async () => {
    await answer({ requestedAction: 'none' })
    expect((await list()).actionRequests).toEqual([])
  })
})
