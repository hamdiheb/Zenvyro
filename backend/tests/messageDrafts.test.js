import request from 'supertest'
import { pool } from '../src/db/databasePool.js'
import { createApp } from '../src/app.js'
import { toJob } from '../src/jobs/jobQueue.js'
import { createDraftReviewQueue, REVIEW_ERROR_CODES } from '../src/jobs/draftReviewJob.js'
import { DRAFT_REVIEW_QUEUE_NAME } from '../src/services/messageDraftsService.js'
import { sendApprovedStaffReply } from './helpers/draftTestHelper.js'
import { createRecordingRealtimePublisher } from './helpers/recordingRealtimePublisher.js'
import { createBusinessWithStaff, insertStaffMemberWithSession } from './helpers/staffTestHelper.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase } from './helpers/databaseTestHelper.js'

// Copilot drafts (#42): draft -> AI review -> approve, and the server-side rule that nothing reaches the
// customer in Human Mode without it. The review job is run by calling its handler with a scripted reviewText,
// so no AI provider and no worker process are involved.

const realtimePublisher = createRecordingRealtimePublisher()
const app = createApp({ realtimePublisher })

const AGENT_TEXT = 'hi, we refund you tomorrow for sure'
const SUGGESTED_TEXT = 'Hi! I have asked our team to review a refund for you.'

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
  realtimePublisher.publishedEvents.length = 0
})

afterAll(async () => {
  await closeTestDatabase()
})

function buildVerdict(overrides = {}) {
  return {
    grammar_status: 'needs_improvement',
    policy_status: 'failed',
    tone_status: 'passed',
    issues: [{ ruleId: null, severity: 'medium', excerpt: 'refund you tomorrow', reason: 'Refunds are reviewed first.' }],
    suggestion: SUGGESTED_TEXT,
    changes: [{ original: AGENT_TEXT, replacement: SUGGESTED_TEXT, reason: 'Do not promise refunds.' }],
    is_meaning_preserved: true,
    is_blocking: false,
    review_coverage: 'full',
    config_version_id: null,
    prompt_version: 'rule-review.v1',
    ai_run_id: null,
    ...overrides,
  }
}

// Runs the queued review job of a revision with a scripted reviewText. attempt 'final' makes it the last try.
async function runReviewJob(revisionId, { verdict = buildVerdict(), error = null, attempt = 'first' } = {}) {
  const jobResult = await pool.query(
    `SELECT * FROM jobs WHERE queue_name = $1 AND dedupe_key = $2 ORDER BY id DESC LIMIT 1`,
    [DRAFT_REVIEW_QUEUE_NAME, revisionId],
  )
  const job = toJob(jobResult.rows[0])
  const reviewCalls = []
  const queue = createDraftReviewQueue({
    reviewText: async (input) => {
      reviewCalls.push(input)
      if (error) throw error
      return verdict
    },
    realtimePublisher,
    logger: { error() {}, warn() {}, log() {} },
  })
  const attemptCount = attempt === 'final' ? job.maximumAttemptCount : 1
  await queue.handle({ ...job, attemptCount }, { signal: new AbortController().signal })
  return { job, reviewCalls }
}

async function createConversation(staff) {
  const response = await request(app)
    .post('/api/conversations')
    .set('Cookie', staff.cookieHeader)
    .send({ customer: { name: 'Riley Customer' } })
  expect(response.status).toBe(201)
  return response.body.conversation
}

async function addCustomerMessage(businessId, conversationId, body = 'Where is my refund?') {
  const result = await pool.query(
    `INSERT INTO messages (business_id, conversation_id, sender_type, body, created_at)
     VALUES ($1, $2, 'customer', $3, clock_timestamp()) RETURNING id`,
    [businessId, conversationId, body],
  )
  return result.rows[0].id
}

function createDraft(staff, conversationId, body = AGENT_TEXT) {
  return request(app).post(`/api/conversations/${conversationId}/drafts`).set('Cookie', staff.cookieHeader).send({ body })
}

function approve(staff, draftId, sendBody) {
  return request(app).post(`/api/drafts/${draftId}/approve`).set('Cookie', staff.cookieHeader).send(sendBody)
}

function sendUnreviewed(staff, draftId, revisionId) {
  return request(app)
    .post(`/api/drafts/${draftId}/send-unreviewed`)
    .set('Cookie', staff.cookieHeader)
    .send({ revisionId })
}

function submitRevision(staff, draftId, body) {
  return request(app).post(`/api/drafts/${draftId}/revisions`).set('Cookie', staff.cookieHeader).send(body)
}

function getDraft(staff, draftId) {
  return request(app).get(`/api/drafts/${draftId}`).set('Cookie', staff.cookieHeader)
}

async function countMessages(conversationId) {
  const result = await pool.query(`SELECT count(*)::int AS message_count FROM messages WHERE conversation_id = $1`, [
    conversationId,
  ])
  return result.rows[0].message_count
}

async function setBypassPolicy(businessId, policy) {
  await pool.query(
    `INSERT INTO business_ai_settings (business_id, copilot_bypass_policy) VALUES ($1, $2)
     ON CONFLICT (business_id) DO UPDATE SET copilot_bypass_policy = EXCLUDED.copilot_bypass_policy`,
    [businessId, policy],
  )
}

// A business with staff, a Human Mode conversation, a customer message, and the agent's draft reviewed.
async function setUpReviewedDraft({ verdict } = {}) {
  const business = await createBusinessWithStaff('copilot')
  const conversation = await createConversation(business.agent)
  await addCustomerMessage(business.businessId, conversation.id)
  const createResponse = await createDraft(business.agent, conversation.id)
  expect(createResponse.status).toBe(202)
  const draft = createResponse.body.draft
  await runReviewJob(draft.currentRevisionId, { verdict })
  return { ...business, conversation, draftId: draft.id, revisionId: draft.currentRevisionId }
}

describe('closing the direct-send bypasses (Human Mode)', () => {
  test('POST /conversations/:id/messages is refused with 409 and nothing is stored', async () => {
    const { agent } = await createBusinessWithStaff('bypass')
    const conversation = await createConversation(agent)
    expect(conversation.mode).toBe('human')

    const response = await request(app)
      .post(`/api/conversations/${conversation.id}/messages`)
      .set('Cookie', agent.cookieHeader)
      .send({ body: 'Unreviewed reply' })

    expect(response.status).toBe(409)
    expect(response.body.error).toBe('Replies must be approved through drafts.')
    expect(await countMessages(conversation.id)).toBe(0)
  })

  test('POST /conversations with firstMessageText is refused and creates nothing', async () => {
    const { agent, businessId } = await createBusinessWithStaff('bypass-first')
    const response = await request(app)
      .post('/api/conversations')
      .set('Cookie', agent.cookieHeader)
      .send({ customer: { name: 'Riley' }, firstMessageText: 'Unreviewed first reply' })

    expect(response.status).toBe(400)
    const result = await pool.query(`SELECT count(*)::int AS conversation_count FROM conversations WHERE business_id = $1`, [businessId])
    expect(result.rows[0].conversation_count).toBe(0)
  })

  test('the only staff message in Human Mode comes from an approved revision', async () => {
    const { agent, conversation, draftId, revisionId } = await setUpReviewedDraft()
    expect((await approve(agent, draftId, { revisionId })).status).toBe(201)

    const result = await pool.query(
      `SELECT count(*)::int AS without_revision FROM messages
       WHERE conversation_id = $1 AND sender_type = 'agent' AND source_draft_revision_id IS NULL`,
      [conversation.id],
    )
    expect(result.rows[0].without_revision).toBe(0)
  })
})

describe('creating a draft and its review', () => {
  test('saves revision 1, queues one review job in the same transaction and answers 202', async () => {
    const { agent } = await createBusinessWithStaff('create')
    const conversation = await createConversation(agent)

    const response = await createDraft(agent, conversation.id, `  ${AGENT_TEXT}  `)

    expect(response.status).toBe(202)
    expect(response.body.draft).toMatchObject({
      status: 'in_review',
      authorUserId: agent.userId,
      canApprove: false,
      currentRevision: { revisionNumber: 1, inputBody: AGENT_TEXT, reviewStatus: 'queued', suggestedBody: null },
    })
    const jobs = await pool.query(`SELECT payload, status FROM jobs WHERE queue_name = $1`, [DRAFT_REVIEW_QUEUE_NAME])
    expect(jobs.rows).toEqual([
      { payload: { draftId: response.body.draft.id, revisionId: response.body.draft.currentRevisionId }, status: 'queued' },
    ])
  })

  test('a completed review moves the draft to awaiting_approval and tells only the author', async () => {
    const business = await createBusinessWithStaff('review')
    const conversation = await createConversation(business.agent)
    const customerMessageId = await addCustomerMessage(business.businessId, conversation.id)
    const { body } = await createDraft(business.agent, conversation.id)

    const { reviewCalls } = await runReviewJob(body.draft.currentRevisionId)

    expect(reviewCalls[0]).toMatchObject({
      businessId: business.businessId,
      text: AGENT_TEXT,
      purpose: 'agent_draft',
      conversationContext: { conversationId: conversation.id, messages: [{ role: 'customer', content: 'Where is my refund?' }] },
    })
    const draftEvents = realtimePublisher.publishedEvents.filter((event) => event.type.startsWith('draft.'))
    expect(draftEvents).toHaveLength(1)
    expect(draftEvents[0]).toMatchObject({ type: 'draft.review_completed', userId: business.agent.userId })
    expect(draftEvents[0].draft).toMatchObject({
      status: 'awaiting_approval',
      canApprove: true,
      hasCustomerWrittenSinceReview: false,
      currentRevision: {
        reviewStatus: 'completed',
        suggestedBody: SUGGESTED_TEXT,
        verdicts: { grammar: 'needs_improvement', policy: 'failed', tone: 'passed' },
        reviewedAgainstMessageId: customerMessageId,
      },
    })
  })

  test('one open draft per agent per conversation', async () => {
    const { agent, admin } = await createBusinessWithStaff('one-draft')
    const conversation = await createConversation(agent)
    expect((await createDraft(agent, conversation.id)).status).toBe(202)
    expect((await createDraft(agent, conversation.id)).status).toBe(409)
    // Another staff member may draft in parallel (admins may reply in any conversation).
    expect((await createDraft(admin, conversation.id)).status).toBe(202)
  })

  test('refused in AI Mode, in a resolved conversation, and for an agent who is not the assignee', async () => {
    const { businessId, agent, admin } = await createBusinessWithStaff('refused')
    const otherAgent = await insertStaffMemberWithSession(businessId, { role: 'agent', email: 'other@refused.test' })
    const aiConversation = await createConversation(admin)
    await pool.query(`UPDATE conversations SET mode = 'ai' WHERE id = $1`, [aiConversation.id])
    const resolvedConversation = await createConversation(admin)
    await pool.query(`UPDATE conversations SET status = 'resolved', resolved_at = now() WHERE id = $1`, [resolvedConversation.id])
    const assignedConversation = await createConversation(admin)
    await pool.query(`UPDATE conversations SET assigned_agent_id = $2 WHERE id = $1`, [assignedConversation.id, agent.userId])

    expect((await createDraft(agent, aiConversation.id)).status).toBe(409)
    expect((await createDraft(agent, resolvedConversation.id)).status).toBe(409)
    expect((await createDraft(otherAgent, assignedConversation.id)).status).toBe(403)
    expect((await createDraft(agent, assignedConversation.id)).status).toBe(202)
  })
})

describe('approving a revision', () => {
  test('sends the stored suggestion, links the message, assigns the sender and audits it', async () => {
    const { agent, conversation, draftId, revisionId } = await setUpReviewedDraft()
    realtimePublisher.publishedEvents.length = 0

    const response = await approve(agent, draftId, { revisionId })

    expect(response.status).toBe(201)
    expect(response.body.message).toMatchObject({ senderType: 'agent', senderId: agent.userId, body: SUGGESTED_TEXT })
    expect(response.body.draft).toMatchObject({ status: 'sent', approvedRevisionId: revisionId, approvedByUserId: agent.userId })
    const messageRow = await pool.query(`SELECT source_draft_revision_id FROM messages WHERE id = $1`, [response.body.message.id])
    expect(messageRow.rows[0].source_draft_revision_id).toBe(revisionId)
    const conversationRow = await pool.query(`SELECT assigned_agent_id FROM conversations WHERE id = $1`, [conversation.id])
    expect(conversationRow.rows[0].assigned_agent_id).toBe(agent.userId)
    const events = await pool.query(`SELECT event_type, actor_user_id, details FROM conversation_events WHERE conversation_id = $1 ORDER BY id`, [conversation.id])
    expect(events.rows).toEqual([
      {
        event_type: 'assigned',
        actor_user_id: agent.userId,
        details: { previousAssigneeId: null, newAssigneeId: agent.userId },
      },
      {
        event_type: 'draft_sent',
        actor_user_id: agent.userId,
        details: { draftId, revisionId, revisionNumber: 1, messageId: response.body.message.id },
      },
    ])
    expect(realtimePublisher.publishedEvents.map((event) => event.type)).toEqual(['message.created', 'conversation.updated'])
  })

  test('a body in the request is ignored: the stored suggestion is sent', async () => {
    const { agent, draftId, revisionId } = await setUpReviewedDraft()
    const response = await approve(agent, draftId, { revisionId, body: 'Yes, full refund today, guaranteed!' })
    expect(response.status).toBe(201)
    expect(response.body.message.body).toBe(SUGGESTED_TEXT)
  })

  test('a repeated approve returns the same message with 200; concurrent approves send one message', async () => {
    const { agent, conversation, draftId, revisionId } = await setUpReviewedDraft()

    const concurrentResponses = await Promise.all([
      approve(agent, draftId, { revisionId }),
      approve(agent, draftId, { revisionId }),
    ])
    expect(concurrentResponses.map((response) => response.status).sort()).toEqual([200, 201])
    const repeatResponse = await approve(agent, draftId, { revisionId })

    expect(repeatResponse.status).toBe(200)
    expect(repeatResponse.body.message.id).toBe(concurrentResponses[0].body.message.id)
    expect(concurrentResponses[1].body.message.id).toBe(concurrentResponses[0].body.message.id)
    expect(await countMessages(conversation.id)).toBe(2) // the customer's message and one reply
  })

  test('approving a superseded revision returns 409', async () => {
    const { agent, draftId, revisionId } = await setUpReviewedDraft()
    const editResponse = await submitRevision(agent, draftId, { body: SUGGESTED_TEXT, baseRevisionId: revisionId })
    expect(editResponse.status).toBe(202)
    expect(editResponse.body.draft.currentRevision).toMatchObject({ revisionNumber: 2, reviewStatus: 'queued' })

    const response = await approve(agent, draftId, { revisionId })

    expect(response.status).toBe(409)
    expect(response.body.error).toMatch(/latest revision/)
  })

  test('a blocking revision cannot be approved', async () => {
    const { agent, conversation, draftId, revisionId } = await setUpReviewedDraft({
      verdict: buildVerdict({ is_blocking: true, suggestion: SUGGESTED_TEXT }),
    })
    const draftResponse = await getDraft(agent, draftId)
    expect(draftResponse.body.draft.canApprove).toBe(false)

    const response = await approve(agent, draftId, { revisionId })

    expect(response.status).toBe(422)
    expect(await countMessages(conversation.id)).toBe(1)
  })

  test('a review without a sendable suggestion cannot be approved', async () => {
    const { agent, draftId, revisionId } = await setUpReviewedDraft({ verdict: buildVerdict({ suggestion: null, changes: [] }) })
    expect((await approve(agent, draftId, { revisionId })).status).toBe(409)
  })

  test('approving before the review finished returns 409', async () => {
    const { agent } = await createBusinessWithStaff('early')
    const conversation = await createConversation(agent)
    const { body } = await createDraft(agent, conversation.id)
    const response = await approve(agent, body.draft.id, { revisionId: body.draft.currentRevisionId })
    expect(response.status).toBe(409)
    expect(response.body.error).toMatch(/not finished/)
  })

  test('after a switch to AI Mode the draft is discarded and approve is refused', async () => {
    const { admin, agent, conversation, draftId, revisionId } = await setUpReviewedDraft()

    const handBackResponse = await request(app)
      .post(`/api/conversations/${conversation.id}/hand-to-ai`)
      .set('Cookie', admin.cookieHeader)
    expect(handBackResponse.status).toBe(200)

    const response = await approve(agent, draftId, { revisionId })
    expect(response.status).toBe(409)
    const draftResponse = await getDraft(agent, draftId)
    expect(draftResponse.body.draft).toMatchObject({ status: 'discarded', discardReason: 'mode_changed' })
    expect(await countMessages(conversation.id)).toBe(1)
  })

  test('the mode is checked under the lock even if a draft was left open', async () => {
    const { agent, conversation, draftId, revisionId } = await setUpReviewedDraft()
    await pool.query(`UPDATE conversations SET mode = 'ai' WHERE id = $1`, [conversation.id])

    const response = await approve(agent, draftId, { revisionId })

    expect(response.status).toBe(409)
    expect(response.body.error).toMatch(/not in human mode/)
  })

  test('only the author may approve, even an admin may not send someone else\'s draft', async () => {
    const { admin, owner, conversation, draftId, revisionId } = await setUpReviewedDraft()
    expect((await approve(admin, draftId, { revisionId })).status).toBe(403)
    expect((await approve(owner, draftId, { revisionId })).status).toBe(403)
    expect(await countMessages(conversation.id)).toBe(1)
  })

  test('an agent cannot send in a conversation assigned to someone else, even from their own draft', async () => {
    const { businessId, agent, conversation, draftId, revisionId } = await setUpReviewedDraft()
    const otherAgent = await insertStaffMemberWithSession(businessId, { role: 'agent', email: 'other@copilot.test' })
    await pool.query(`UPDATE conversations SET assigned_agent_id = $2 WHERE id = $1`, [conversation.id, otherAgent.userId])

    const response = await approve(agent, draftId, { revisionId })

    expect(response.status).toBe(403)
  })

  test('a draft of another business is not found', async () => {
    const { draftId, revisionId } = await setUpReviewedDraft()
    const otherBusiness = await createBusinessWithStaff('intruder')
    expect((await getDraft(otherBusiness.owner, draftId)).status).toBe(404)
    expect((await approve(otherBusiness.agent, draftId, { revisionId })).status).toBe(404)
  })
})

describe('revisions', () => {
  test('an edit before the review finished supersedes the old revision and its job', async () => {
    const { agent } = await createBusinessWithStaff('supersede')
    const conversation = await createConversation(agent)
    const { body } = await createDraft(agent, conversation.id)
    const firstRevisionId = body.draft.currentRevisionId

    const editResponse = await submitRevision(agent, body.draft.id, { body: 'Hello! Let me check.', baseRevisionId: firstRevisionId })
    expect(editResponse.status).toBe(202)

    const revisions = await pool.query(
      `SELECT revision_number, review_status FROM message_draft_revisions WHERE draft_id = $1 ORDER BY revision_number`,
      [body.draft.id],
    )
    expect(revisions.rows).toEqual([
      { revision_number: 1, review_status: 'superseded' },
      { revision_number: 2, review_status: 'queued' },
    ])
    const jobs = await pool.query(`SELECT dedupe_key, status FROM jobs WHERE queue_name = $1 ORDER BY id`, [DRAFT_REVIEW_QUEUE_NAME])
    expect(jobs.rows).toEqual([
      { dedupe_key: firstRevisionId, status: 'superseded' },
      { dedupe_key: editResponse.body.draft.currentRevisionId, status: 'queued' },
    ])

    // A late run of the old job changes nothing and tells no one.
    const { reviewCalls } = await runReviewJob(firstRevisionId)
    expect(reviewCalls).toHaveLength(0)
    expect((await getDraft(agent, body.draft.id)).body.draft.status).toBe('in_review')
  })

  test('an edit based on a stale revision returns 409', async () => {
    const { agent, draftId, revisionId } = await setUpReviewedDraft()
    expect((await submitRevision(agent, draftId, { body: 'Edit one', baseRevisionId: revisionId })).status).toBe(202)
    expect((await submitRevision(agent, draftId, { body: 'Edit two', baseRevisionId: revisionId })).status).toBe(409)
  })

  test('the edited suggestion is reviewed again, then approved', async () => {
    const { agent, conversation, draftId, revisionId } = await setUpReviewedDraft()
    const edited = 'Hi! I have asked our team to review a refund. You will hear from us soon.'
    const { body } = await submitRevision(agent, draftId, { body: edited, baseRevisionId: revisionId })
    await runReviewJob(body.draft.currentRevisionId, {
      verdict: buildVerdict({ grammar_status: 'passed', policy_status: 'passed', issues: [], suggestion: edited, changes: [] }),
    })

    const response = await approve(agent, draftId, { revisionId: body.draft.currentRevisionId })

    expect(response.status).toBe(201)
    expect(response.body.message.body).toBe(edited)
    expect(await countMessages(conversation.id)).toBe(2)
  })
})

describe('agent disconnect and staleness', () => {
  test('after reconnecting, the agent restores the draft with its stored review', async () => {
    const { agent, admin, conversation, draftId } = await setUpReviewedDraft()

    const response = await request(app)
      .get(`/api/conversations/${conversation.id}/drafts?mine=true`)
      .set('Cookie', agent.cookieHeader)

    expect(response.status).toBe(200)
    expect(response.body.drafts).toHaveLength(1)
    expect(response.body.drafts[0]).toMatchObject({
      id: draftId,
      status: 'awaiting_approval',
      currentRevision: { inputBody: AGENT_TEXT, suggestedBody: SUGGESTED_TEXT, reviewStatus: 'completed' },
    })
    // Another staff member's own list does not include it.
    const adminMine = await request(app).get(`/api/conversations/${conversation.id}/drafts?mine=true`).set('Cookie', admin.cookieHeader)
    expect(adminMine.body.drafts).toEqual([])
  })

  test('a customer message after the review flags the draft as stale but does not block it', async () => {
    const { businessId, agent, conversation, draftId, revisionId } = await setUpReviewedDraft()
    await addCustomerMessage(businessId, conversation.id, 'Hello? Anyone there?')

    const draftResponse = await getDraft(agent, draftId)
    expect(draftResponse.body.draft.hasCustomerWrittenSinceReview).toBe(true)
    expect((await approve(agent, draftId, { revisionId })).status).toBe(201)
  })
})

describe('review failure and send-unreviewed (Q3)', () => {
  async function setUpFailedReview({ verdict, error } = {}) {
    const business = await createBusinessWithStaff('failed')
    const conversation = await createConversation(business.agent)
    const { body } = await createDraft(business.agent, conversation.id)
    const revisionId = body.draft.currentRevisionId
    await runReviewJob(revisionId, { verdict, error, attempt: 'final' })
    return { ...business, conversation, draftId: body.draft.id, revisionId }
  }

  test('an AI outage is retried while attempts remain', async () => {
    const { agent } = await createBusinessWithStaff('retry')
    const conversation = await createConversation(agent)
    const { body } = await createDraft(agent, conversation.id)
    const unavailable = buildVerdict({ review_coverage: 'deterministic_only', grammar_status: null, policy_status: null, tone_status: null, issues: [], suggestion: null, changes: [] })

    await expect(runReviewJob(body.draft.currentRevisionId, { verdict: unavailable })).rejects.toThrow(/unavailable/)
    expect((await getDraft(agent, body.draft.id)).body.draft.status).toBe('in_review')
  })

  test('after the last attempt the review is recorded failed and the author is told', async () => {
    const { agent, draftId } = await setUpFailedReview({ error: new Error('provider exploded') })

    const draftResponse = await getDraft(agent, draftId)
    expect(draftResponse.body.draft).toMatchObject({
      status: 'review_failed',
      canApprove: false,
      canSendUnreviewed: true,
      currentRevision: { reviewStatus: 'failed', reviewError: REVIEW_ERROR_CODES.reviewError, suggestedBody: null },
    })
    expect(realtimePublisher.publishedEvents.at(-1)).toMatchObject({ type: 'draft.review_failed', userId: agent.userId })
  })

  test('a review job that timed out for good is recorded failed, so the author is not left waiting (#176)', async () => {
    const { agent } = await createBusinessWithStaff('timedout')
    const conversation = await createConversation(agent)
    const { body } = await createDraft(agent, conversation.id)
    const jobResult = await pool.query(`SELECT * FROM jobs WHERE queue_name = $1 AND dedupe_key = $2`, [
      DRAFT_REVIEW_QUEUE_NAME,
      body.draft.currentRevisionId,
    ])
    const queue = createDraftReviewQueue({ reviewText: async () => buildVerdict(), realtimePublisher, logger: { error() {}, warn() {}, log() {} } })

    await queue.onPermanentFailure(toJob(jobResult.rows[0]))

    expect((await getDraft(agent, body.draft.id)).body.draft).toMatchObject({
      status: 'review_failed',
      currentRevision: { reviewStatus: 'failed', reviewError: REVIEW_ERROR_CODES.reviewError },
    })
  })

  test('send-unreviewed is refused unless the review is recorded failed', async () => {
    const { businessId, agent, draftId, revisionId } = await setUpReviewedDraft()
    await setBypassPolicy(businessId, 'all_staff')
    const response = await sendUnreviewed(agent, draftId, revisionId)
    expect(response.status).toBe(409)

    const queuedConversation = await createConversation(agent)
    const { body } = await createDraft(agent, queuedConversation.id)
    expect((await sendUnreviewed(agent, body.draft.id, body.draft.currentRevisionId)).status).toBe(409)
  })

  test('send-unreviewed follows the business bypass policy', async () => {
    const { businessId, agent, draftId, revisionId } = await setUpFailedReview({ error: new Error('down') })

    expect((await sendUnreviewed(agent, draftId, revisionId)).status).toBe(403) // default: not_allowed
    await setBypassPolicy(businessId, 'managers_only')
    expect((await sendUnreviewed(agent, draftId, revisionId)).status).toBe(403)
  })

  test('when used, it sends the agent text and writes a review_bypassed event', async () => {
    const { businessId, agent, conversation, draftId, revisionId } = await setUpFailedReview({ error: new Error('down') })
    await setBypassPolicy(businessId, 'all_staff')

    const response = await sendUnreviewed(agent, draftId, revisionId)

    expect(response.status).toBe(201)
    expect(response.body.message.body).toBe(AGENT_TEXT)
    const events = await pool.query(
      `SELECT event_type, actor_user_id, details FROM conversation_events WHERE conversation_id = $1 AND event_type <> 'assigned'`,
      [conversation.id],
    )
    expect(events.rows).toEqual([
      {
        event_type: 'review_bypassed',
        actor_user_id: agent.userId,
        details: { draftId, revisionId, revisionNumber: 1, messageId: response.body.message.id, reviewError: 'review_error' },
      },
    ])
    expect((await sendUnreviewed(agent, draftId, revisionId)).status).toBe(200)
    expect(await countMessages(conversation.id)).toBe(1)
  })

  test('a blocking result from the deterministic checks still stops an unreviewed send', async () => {
    const blocking = buildVerdict({
      review_coverage: 'deterministic_only',
      grammar_status: null,
      policy_status: 'failed',
      tone_status: null,
      issues: [{ ruleId: null, severity: 'critical', excerpt: '4111 1111 1111 1111', reason: 'Card number' }],
      suggestion: null,
      changes: [],
      is_blocking: true,
    })
    const { businessId, agent, conversation, draftId, revisionId } = await setUpFailedReview({ verdict: blocking })
    await setBypassPolicy(businessId, 'all_staff')

    expect((await getDraft(agent, draftId)).body.draft.currentRevision).toMatchObject({
      reviewStatus: 'failed',
      reviewError: REVIEW_ERROR_CODES.aiUnavailable,
      isBlocking: true,
    })
    expect((await sendUnreviewed(agent, draftId, revisionId)).status).toBe(422)
    expect(await countMessages(conversation.id)).toBe(0)
  })
})

describe('discard and audit', () => {
  test('a discarded draft cannot be sent; the agent can start a new one', async () => {
    const { agent, conversation, draftId, revisionId } = await setUpReviewedDraft()

    const discardResponse = await request(app).post(`/api/drafts/${draftId}/discard`).set('Cookie', agent.cookieHeader)
    expect(discardResponse.status).toBe(200)
    expect(discardResponse.body.draft).toMatchObject({ status: 'discarded', discardReason: 'agent' })

    expect((await approve(agent, draftId, { revisionId })).status).toBe(409)
    expect((await createDraft(agent, conversation.id)).status).toBe(202)
  })

  test('a reviewed revision and a conversation event cannot be edited', async () => {
    const { agent, draftId, revisionId } = await setUpReviewedDraft()
    await approve(agent, draftId, { revisionId })

    await expect(
      pool.query(`UPDATE message_draft_revisions SET suggested_body = 'changed' WHERE id = $1`, [revisionId]),
    ).rejects.toThrow(/final/)
    await expect(pool.query(`UPDATE conversation_events SET details = '{}'::jsonb`)).rejects.toThrow(/append-only/)
  })
})

describe('removing the author of a sent reply (#189)', () => {
  it('keeps the message and the draft, unassigns the conversation and signs the person out', async () => {
    const { owner, agent } = await createBusinessWithStaff('removed-author')
    const { id: conversationId } = await createConversation(agent)
    const sendResponse = await sendApprovedStaffReply(app, {
      cookieHeader: agent.cookieHeader,
      conversationId,
      body: 'Your order is on its way.',
    })
    expect(sendResponse.status).toBe(201)

    const removeResponse = await request(app).delete(`/api/users/${agent.userId}`).set('Cookie', owner.cookieHeader)
    expect(removeResponse.status).toBe(204)

    const messagesResponse = await request(app)
      .get(`/api/conversations/${conversationId}/messages`)
      .set('Cookie', owner.cookieHeader)
    expect(messagesResponse.body.messages).toContainEqual(
      expect.objectContaining({ body: 'Your order is on its way.', senderId: agent.userId }),
    )
    const storedRows = await pool.query(
      `SELECT draft.status, conversation.assigned_agent_id
       FROM message_drafts AS draft JOIN conversations AS conversation ON conversation.id = draft.conversation_id
       WHERE draft.conversation_id = $1`,
      [conversationId],
    )
    expect(storedRows.rows).toEqual([{ status: 'sent', assigned_agent_id: null }])
    const signedOutResponse = await request(app).get('/api/authentication/me').set('Cookie', agent.cookieHeader)
    expect(signedOutResponse.status).toBe(401)
  })
})
