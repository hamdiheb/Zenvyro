import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { runInTransaction } from '../src/db/runInTransaction.js'
import { enqueueJob } from '../src/jobs/jobQueue.js'
import { appendMessageInTransaction } from '../src/services/conversationMessagesService.js'
import { isStaffStatusTransitionAllowed, statusAfterMessage } from '../src/services/conversationStateMachine.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase, ownerPool } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'

// #43: the conversation state machine, the takeover / hand-to-ai commands and the conversation_events audit.

const CONVERSATIONS_PATH = '/api/conversations'

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
})

afterAll(async () => {
  await closeTestDatabase()
})

async function setUp({ status = 'open', mode = 'ai', assignedAgentKey = null, defaultMode = null } = {}) {
  const business = await createBusinessWithStaff('state')
  if (defaultMode) {
    await pool.query(
      `INSERT INTO business_ai_settings (business_id, default_mode) VALUES ($1, $2)
       ON CONFLICT (business_id) DO UPDATE SET default_mode = EXCLUDED.default_mode`,
      [business.businessId, defaultMode],
    )
  }
  const customerResult = await pool.query(
    `INSERT INTO customers (business_id, name) VALUES ($1, 'State Customer') RETURNING id`,
    [business.businessId],
  )
  const conversationResult = await pool.query(
    `INSERT INTO conversations (business_id, customer_id, status, mode, assigned_agent_id, resolved_at)
     VALUES ($1, $2, $3, $4, $5, CASE WHEN $3::text = 'resolved' THEN now() END)
     RETURNING id`,
    [business.businessId, customerResult.rows[0].id, status, mode, assignedAgentKey ? business[assignedAgentKey].userId : null],
  )
  return { ...business, conversationId: conversationResult.rows[0].id }
}

function patch(staffMember, conversationId, body) {
  return request(app).patch(`${CONVERSATIONS_PATH}/${conversationId}`).set('Cookie', staffMember.cookieHeader).send(body)
}

function command(staffMember, conversationId, commandName) {
  return request(app).post(`${CONVERSATIONS_PATH}/${conversationId}/${commandName}`).set('Cookie', staffMember.cookieHeader)
}

async function readEvents(conversationId) {
  const result = await pool.query(
    `SELECT event_type, actor_type, actor_user_id, details FROM conversation_events WHERE conversation_id = $1 ORDER BY id`,
    [conversationId],
  )
  return result.rows
}

async function readConversation(conversationId) {
  const result = await pool.query(
    `SELECT status, mode, assigned_agent_id, escalated_at, escalation_reason, mode_changed_at, resolved_at
     FROM conversations WHERE id = $1`,
    [conversationId],
  )
  return result.rows[0]
}

async function enqueueAutopilotJob({ businessId, conversationId }) {
  const { job } = await runInTransaction((client) =>
    enqueueJob(client, { queueName: 'autopilot_reply', businessId, payload: { conversationId } }),
  )
  return job.id
}

async function readJobStatus(jobId) {
  return (await pool.query(`SELECT status FROM jobs WHERE id = $1`, [jobId])).rows[0].status
}

describe('the transition table', () => {
  it.each([
    ['open', 'pending', true],
    ['open', 'escalated', true],
    ['pending', 'resolved', true],
    ['escalated', 'open', true],
    ['resolved', 'open', true],
    ['resolved', 'pending', false],
    ['resolved', 'escalated', false],
    ['open', 'open', true],
  ])('%s -> %s allowed: %s', (fromStatus, toStatus, isAllowed) => {
    expect(isStaffStatusTransitionAllowed(fromStatus, toStatus)).toBe(isAllowed)
  })

  it('opens on the right messages', () => {
    expect(statusAfterMessage({ senderType: 'customer', status: 'resolved' })).toBe('open')
    expect(statusAfterMessage({ senderType: 'customer', status: 'pending' })).toBe('open')
    expect(statusAfterMessage({ senderType: 'customer', status: 'escalated' })).toBeNull()
    expect(statusAfterMessage({ senderType: 'agent', status: 'escalated' })).toBe('open')
    expect(statusAfterMessage({ senderType: 'agent', status: 'pending' })).toBeNull()
  })
})

describe('PATCH /api/conversations/:id', () => {
  it('answers 409 to an invalid transition and changes nothing', async () => {
    const { owner, conversationId } = await setUp({ status: 'resolved' })

    const response = await patch(owner, conversationId, { status: 'pending' })

    expect(response.status).toBe(409)
    expect(response.body.error).toBe('A conversation cannot move from resolved to pending.')
    expect((await readConversation(conversationId)).status).toBe('resolved')
    expect(await readEvents(conversationId)).toEqual([])
  })

  it('refuses mode with 400: it has its own commands', async () => {
    const { owner, conversationId } = await setUp()
    const response = await patch(owner, conversationId, { mode: 'human' })
    expect(response.status).toBe(400)
    expect(response.body.error).toMatch(/takeover/)
  })

  it('writes one status_changed event per change, and none for a no-op', async () => {
    const { agent, conversationId } = await setUp({ mode: 'human' })

    expect((await patch(agent, conversationId, { status: 'pending' })).status).toBe(200)
    expect((await patch(agent, conversationId, { status: 'pending' })).status).toBe(200)

    expect(await readEvents(conversationId)).toEqual([
      {
        event_type: 'status_changed',
        actor_type: 'agent',
        actor_user_id: agent.userId,
        details: { previousStatus: 'open', newStatus: 'pending' },
      },
    ])
  })

  it('escalation moves an AI conversation to human, records why, and cancels queued AI jobs', async () => {
    const { agent, businessId, conversationId } = await setUp({ mode: 'ai' })
    const jobId = await enqueueAutopilotJob({ businessId, conversationId })

    const response = await patch(agent, conversationId, { status: 'escalated', escalationReason: 'Asked for a refund' })

    expect(response.status).toBe(200)
    expect(response.body.conversation).toMatchObject({ status: 'escalated', mode: 'human', escalationReason: 'Asked for a refund' })
    expect(response.body.conversation.escalatedAt).not.toBeNull()
    expect(response.body.conversation.modeChangedAt).not.toBeNull()
    expect(await readJobStatus(jobId)).toBe('cancelled')
    expect((await readEvents(conversationId)).map((event) => [event.event_type, event.details])).toEqual([
      ['escalated', { previousStatus: 'open', escalationReason: 'Asked for a refund' }],
      ['mode_changed', { previousMode: 'ai', newMode: 'human', reason: 'escalation', cancelledAiJobCount: 1, discardedDraftIds: [] }],
    ])
  })

  it('accepts escalationReason only with status escalated', async () => {
    const { owner, conversationId } = await setUp()
    const response = await patch(owner, conversationId, { status: 'pending', escalationReason: 'why' })
    expect(response.status).toBe(400)
  })

  it('reopening a resolved conversation puts it in the business default mode, with both events', async () => {
    const { owner, conversationId } = await setUp({ status: 'resolved', mode: 'human', defaultMode: 'ai' })

    const response = await patch(owner, conversationId, { status: 'open' })

    expect(response.body.conversation).toMatchObject({ status: 'open', mode: 'ai', resolvedAt: null })
    expect((await readEvents(conversationId)).map((event) => event.event_type)).toEqual(['status_changed', 'mode_changed'])
  })

  it('writes an assigned event, and lets an agent assign only themselves', async () => {
    const { owner, agent, admin, conversationId } = await setUp({ mode: 'human' })

    expect((await patch(agent, conversationId, { assignedAgentId: admin.userId })).status).toBe(403)
    expect((await patch(agent, conversationId, { assignedAgentId: agent.userId })).status).toBe(200)
    expect((await patch(owner, conversationId, { assignedAgentId: admin.userId })).status).toBe(200)
    expect((await patch(agent, conversationId, { assignedAgentId: null })).status).toBe(403)

    expect((await readEvents(conversationId)).map((event) => [event.event_type, event.actor_user_id, event.details])).toEqual([
      ['assigned', agent.userId, { previousAssigneeId: null, newAssigneeId: agent.userId }],
      ['assigned', owner.userId, { previousAssigneeId: agent.userId, newAssigneeId: admin.userId }],
    ])
  })
})

describe('POST /api/conversations/:id/takeover', () => {
  it('sets mode human, self-assigns, cancels the queued autopilot job and writes the events', async () => {
    const { agent, businessId, conversationId } = await setUp({ mode: 'ai' })
    const jobId = await enqueueAutopilotJob({ businessId, conversationId })
    const otherConversation = await pool.query(
      `INSERT INTO conversations (business_id, customer_id, mode)
       SELECT business_id, customer_id, 'ai' FROM conversations WHERE id = $1 RETURNING id`,
      [conversationId],
    )
    const otherJobId = await enqueueAutopilotJob({ businessId, conversationId: otherConversation.rows[0].id })

    const response = await command(agent, conversationId, 'takeover')

    expect(response.status).toBe(200)
    expect(response.body.conversation).toMatchObject({ mode: 'human', assignedAgentId: agent.userId })
    expect(await readJobStatus(jobId)).toBe('cancelled')
    expect(await readJobStatus(otherJobId)).toBe('queued')
    expect(await readEvents(conversationId)).toEqual([
      {
        event_type: 'mode_changed',
        actor_type: 'agent',
        actor_user_id: agent.userId,
        details: { previousMode: 'ai', newMode: 'human', reason: 'takeover', cancelledAiJobCount: 1, discardedDraftIds: [] },
      },
      {
        event_type: 'assigned',
        actor_type: 'agent',
        actor_user_id: agent.userId,
        details: { previousAssigneeId: null, newAssigneeId: agent.userId },
      },
    ])
  })

  it('cancels the job in the same transaction: when the takeover fails, the job is still queued', async () => {
    const { agent, businessId, conversationId } = await setUp({ mode: 'ai' })
    const jobId = await enqueueAutopilotJob({ businessId, conversationId })
    // Make the audit write fail after the job was cancelled and the mode changed.
    await ownerPool.query(`
      CREATE FUNCTION fail_mode_changed_event() RETURNS trigger AS $$
      BEGIN
        IF NEW.event_type = 'mode_changed' THEN RAISE EXCEPTION 'injected failure'; END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER fail_mode_changed_event BEFORE INSERT ON conversation_events
        FOR EACH ROW EXECUTE FUNCTION fail_mode_changed_event();
    `)
    try {
      const response = await command(agent, conversationId, 'takeover')
      expect(response.status).toBe(500)
    } finally {
      await ownerPool.query(`DROP TRIGGER fail_mode_changed_event ON conversation_events; DROP FUNCTION fail_mode_changed_event();`)
    }

    expect(await readJobStatus(jobId)).toBe('queued')
    expect(await readConversation(conversationId)).toMatchObject({ mode: 'ai', assigned_agent_id: null, mode_changed_at: null })
    expect(await readEvents(conversationId)).toEqual([])
  })

  it('is a no-op the second time', async () => {
    const { agent, conversationId } = await setUp({ mode: 'ai' })
    await command(agent, conversationId, 'takeover')
    const response = await command(agent, conversationId, 'takeover')
    expect(response.status).toBe(200)
    expect(await readEvents(conversationId)).toHaveLength(2)
  })

  it('does not let an agent take a conversation from another agent, but an admin can', async () => {
    const { agent, admin, conversationId } = await setUp({ mode: 'human', assignedAgentKey: 'owner' })
    expect((await command(agent, conversationId, 'takeover')).status).toBe(403)
    const response = await command(admin, conversationId, 'takeover')
    expect(response.status).toBe(200)
    expect(response.body.conversation.assignedAgentId).toBe(admin.userId)
  })

  it('refuses a resolved conversation with 409', async () => {
    const { agent, conversationId } = await setUp({ status: 'resolved' })
    expect((await command(agent, conversationId, 'takeover')).status).toBe(409)
  })

  it('answers 404 to another business', async () => {
    const { conversationId } = await setUp()
    const otherBusiness = await createBusinessWithStaff('other-state')
    expect((await command(otherBusiness.owner, conversationId, 'takeover')).status).toBe(404)
  })
})

describe('POST /api/conversations/:id/hand-to-ai', () => {
  it('sets mode ai, reopens an escalated conversation and writes the events', async () => {
    const { owner, conversationId } = await setUp({ status: 'escalated', mode: 'human' })

    const response = await command(owner, conversationId, 'hand-to-ai')

    expect(response.status).toBe(200)
    expect(response.body.conversation).toMatchObject({ mode: 'ai', status: 'open' })
    expect((await readEvents(conversationId)).map((event) => [event.event_type, event.details])).toEqual([
      ['status_changed', { previousStatus: 'escalated', newStatus: 'open' }],
      ['mode_changed', { previousMode: 'human', newMode: 'ai', reason: 'hand_back', cancelledAiJobCount: 0, discardedDraftIds: [] }],
    ])
  })

  it('refuses a resolved conversation with 409', async () => {
    const { owner, conversationId } = await setUp({ status: 'resolved', mode: 'human' })
    expect((await command(owner, conversationId, 'hand-to-ai')).status).toBe(409)
  })
})

describe('messages move the status', () => {
  // A staff message needs a draft revision (#42, #149); a stand-in row is enough for the state rules here.
  async function insertDraftRevision({ businessId, conversationId, authorUserId }) {
    const draftResult = await pool.query(
      `INSERT INTO message_drafts (business_id, conversation_id, author_user_id) VALUES ($1, $2, $3) RETURNING id`,
      [businessId, conversationId, authorUserId],
    )
    const revisionResult = await pool.query(
      `INSERT INTO message_draft_revisions (business_id, draft_id, revision_number, input_body)
       VALUES ($1, $2, 1, 'Hello') RETURNING id`,
      [businessId, draftResult.rows[0].id],
    )
    return revisionResult.rows[0].id
  }

  async function appendAs(senderType, { businessId, conversationId, senderId = null }) {
    const sourceDraftRevisionId = senderType === 'agent'
      ? await insertDraftRevision({ businessId, conversationId, authorUserId: senderId })
      : null
    return runInTransaction((client) =>
      appendMessageInTransaction(client, { businessId, conversationId, senderType, senderId, body: 'Hello', sourceDraftRevisionId }),
    )
  }

  it('a customer message on resolved reopens it in the default mode, as the customer', async () => {
    const { businessId, conversationId } = await setUp({ status: 'resolved', mode: 'human', defaultMode: 'ai' })

    const result = await appendAs('customer', { businessId, conversationId })

    expect(result.conversation).toMatchObject({ status: 'open', mode: 'ai' })
    expect((await readEvents(conversationId)).map((event) => [event.event_type, event.actor_type, event.actor_user_id])).toEqual([
      ['status_changed', 'customer', null],
      ['mode_changed', 'customer', null],
    ])
  })

  it('a customer message on pending opens it (#47)', async () => {
    const { businessId, conversationId } = await setUp({ status: 'pending', mode: 'human' })
    const result = await appendAs('customer', { businessId, conversationId })
    expect(result.conversation.status).toBe('open')
    expect((await readEvents(conversationId)).map((event) => event.event_type)).toEqual(['status_changed'])
  })

  it('a staff reply on escalated opens it', async () => {
    const { businessId, agent, conversationId } = await setUp({ status: 'escalated', mode: 'ai' })
    const result = await appendAs('agent', { businessId, conversationId, senderId: agent.userId })
    expect(result.conversation.status).toBe('open')
    expect(await readEvents(conversationId)).toEqual([
      {
        event_type: 'status_changed',
        actor_type: 'agent',
        actor_user_id: agent.userId,
        details: { previousStatus: 'escalated', newStatus: 'open' },
      },
    ])
  })
})

describe('GET /api/conversations/:id/events', () => {
  it('lists the audit trail, oldest first, to staff of the business only', async () => {
    const { agent, conversationId } = await setUp({ mode: 'ai' })
    await command(agent, conversationId, 'takeover')

    const response = await request(app).get(`${CONVERSATIONS_PATH}/${conversationId}/events`).set('Cookie', agent.cookieHeader)

    expect(response.status).toBe(200)
    expect(response.body.events.map((event) => [event.type, event.actorType, event.actorUserId])).toEqual([
      ['mode_changed', 'agent', agent.userId],
      ['assigned', 'agent', agent.userId],
    ])

    const otherBusiness = await createBusinessWithStaff('other-events')
    const otherResponse = await request(app).get(`${CONVERSATIONS_PATH}/${conversationId}/events`).set('Cookie', otherBusiness.owner.cookieHeader)
    expect(otherResponse.status).toBe(404)
  })
})
