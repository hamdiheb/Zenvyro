import request from 'supertest'
import { createHash } from 'node:crypto'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { TEST_PASSWORD, createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase } from './helpers/databaseTestHelper.js'
import { createWorkspaceDeletionQueue, WORKSPACE_DELETION_QUEUE_NAME } from '../src/jobs/workspaceDeletionJob.js'
import { formatEuropeanDate, WORKSPACE_DELETION_WAIT_SECONDS } from '../src/services/dataRequestsService.js'

// Data subject requests (#203): customer export and deletion, workspace deletion after 14 days, and the audit log.

const SILENT_LOGGER = { info() {}, warn() {}, error() {} }

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
})

afterAll(async () => {
  await closeTestDatabase()
})

async function readWidgetKey(businessId) {
  const result = await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [businessId])
  return result.rows[0].widget_key
}

async function startWidgetSession(widgetKey, name = 'Visitor Ada') {
  return request(app).post('/api/widget/sessions').send({ widgetKey, name, email: 'ada@example.com' })
}

// A customer with one conversation and a row in every table that hangs off it, linked the way the app links them:
// a sent draft whose revision was reviewed by an AI run, and the staff message that came from that revision.
async function createCustomerWithEverything(staff, name = 'Visitor Ada') {
  const sessionResponse = await startWidgetSession(await readWidgetKey(staff.businessId), name)
  expect(sessionResponse.status).toBe(201)
  const sessionToken = sessionResponse.body.sessionToken
  const sessionRow = (
    await pool.query(
      'SELECT customer_id, conversation_id FROM widget_sessions WHERE token_hash = $1',
      [createHash('sha256').update(sessionToken).digest('hex')],
    )
  ).rows[0]
  const { businessId } = staff
  const customerId = sessionRow.customer_id
  const conversationId = sessionRow.conversation_id
  const agentId = staff.agent.userId

  await pool.query(
    `INSERT INTO messages (business_id, conversation_id, sender_type, sender_customer_id, body)
     VALUES ($1, $2, 'customer', $3, 'Where is my order 1234?')`,
    [businessId, conversationId, customerId],
  )
  const aiRunId = (
    await pool.query(
      `INSERT INTO ai_runs (business_id, conversation_id, purpose, status, provider, model, prompt_version, request_payload)
       VALUES ($1, $2, 'draft_review', 'succeeded', 'test-provider', 'test-model', 'v1', '{"prompt": "order 1234"}')
       RETURNING id`,
      [businessId, conversationId],
    )
  ).rows[0].id
  const draftId = (
    await pool.query(
      `INSERT INTO message_drafts (business_id, conversation_id, author_user_id) VALUES ($1, $2, $3) RETURNING id`,
      [businessId, conversationId, agentId],
    )
  ).rows[0].id
  const revisionId = (
    await pool.query(
      `INSERT INTO message_draft_revisions
         (business_id, draft_id, revision_number, input_body, created_by_user_id, review_status, reviewed_at, ai_run_id)
       VALUES ($1, $2, 1, 'It ships today.', $3, 'completed', now(), $4)
       RETURNING id`,
      [businessId, draftId, agentId, aiRunId],
    )
  ).rows[0].id
  await pool.query(
    `UPDATE message_drafts
     SET current_revision_id = $2, approved_revision_id = $2, approved_at = now(), status = 'sent'
     WHERE id = $1`,
    [draftId, revisionId],
  )
  await pool.query(
    `INSERT INTO messages (business_id, conversation_id, sender_type, sender_user_id, body, source_draft_revision_id)
     VALUES ($1, $2, 'agent', $3, 'It ships today.', $4)`,
    [businessId, conversationId, agentId, revisionId],
  )
  await pool.query(
    `INSERT INTO internal_notes (business_id, conversation_id, author_user_id, body)
     VALUES ($1, $2, $3, 'Asked twice already')`,
    [businessId, conversationId, agentId],
  )
  const labelId = (
    await pool.query(
      `INSERT INTO labels (business_id, name) VALUES ($1, 'Shipping')
       ON CONFLICT (business_id, name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [businessId],
    )
  ).rows[0].id
  await pool.query(
    `INSERT INTO conversation_labels (business_id, conversation_id, label_id) VALUES ($1, $2, $3)`,
    [businessId, conversationId, labelId],
  )
  await pool.query(
    `INSERT INTO conversation_events (business_id, conversation_id, event_type, actor_type, actor_user_id)
     VALUES ($1, $2, 'draft_sent', 'agent', $3)`,
    [businessId, conversationId, agentId],
  )

  return { customerId, conversationId, sessionToken, labelId }
}

const CUSTOMER_DATA_TABLES = [
  'conversations',
  'messages',
  'internal_notes',
  'conversation_labels',
  'conversation_events',
  'ai_runs',
  'message_drafts',
]

async function countRowsForConversation(conversationId) {
  const counts = {}
  for (const tableName of CUSTOMER_DATA_TABLES) {
    const column = tableName === 'conversations' ? 'id' : 'conversation_id'
    const result = await pool.query(`SELECT count(*)::int AS row_count FROM ${tableName} WHERE ${column} = $1`, [conversationId])
    counts[tableName] = result.rows[0].row_count
  }
  return counts
}

async function readAuditRows(businessId) {
  const result = await pool.query(
    'SELECT action, actor_user_id, customer_id, details FROM data_request_audit_log WHERE business_id = $1 ORDER BY id',
    [businessId],
  )
  return result.rows
}

describe('POST /api/customers/:customerId/export', () => {
  it('returns everything stored about the customer, without secrets, and records the export', async () => {
    const staff = await createBusinessWithStaff('export')
    const { customerId, conversationId } = await createCustomerWithEverything(staff)

    const response = await request(app).post(`/api/customers/${customerId}/export`).set('Cookie', staff.admin.cookieHeader)

    expect(response.status).toBe(200)
    expect(response.headers['content-disposition']).toContain(`customer-${customerId}.json`)
    const exported = response.body
    expect(exported.exportFormatVersion).toBe(1)
    expect(exported.customer).toMatchObject({ id: customerId, name: 'Visitor Ada', email: 'ada@example.com' })
    expect(exported.conversations.map((row) => row.id)).toEqual([conversationId])
    expect(exported.messages.map((row) => row.body)).toEqual(['Where is my order 1234?', 'It ships today.'])
    expect(exported.internalNotes.map((row) => row.body)).toEqual(['Asked twice already'])
    expect(exported.conversationLabels.map((row) => row.label)).toEqual(['Shipping'])
    expect(exported.conversationEvents).toHaveLength(1)
    expect(exported.aiRuns[0].request_payload).toEqual({ prompt: 'order 1234' })
    expect(exported.messageDrafts).toHaveLength(1)
    expect(exported.messageDraftRevisions.map((row) => row.input_body)).toEqual(['It ships today.'])
    expect(exported.widgetSessions).toHaveLength(1)
    expect(JSON.stringify(exported)).not.toContain('token_hash')
    expect(JSON.stringify(exported)).not.toContain('business_id')

    expect(await readAuditRows(staff.businessId)).toEqual([
      {
        action: 'customer_exported',
        actor_user_id: staff.admin.userId,
        customer_id: customerId,
        details: { conversationCount: 1, messageCount: 2 },
      },
    ])
  })

  it('is refused to agents and finds no customer of another business', async () => {
    const first = await createBusinessWithStaff('first')
    const second = await createBusinessWithStaff('second')
    const { customerId } = await createCustomerWithEverything(first)

    const agentResponse = await request(app).post(`/api/customers/${customerId}/export`).set('Cookie', first.agent.cookieHeader)
    expect(agentResponse.status).toBe(403)
    const otherBusinessResponse = await request(app)
      .post(`/api/customers/${customerId}/export`)
      .set('Cookie', second.owner.cookieHeader)
    expect(otherBusinessResponse.status).toBe(404)
    const malformedResponse = await request(app).post('/api/customers/not-an-id/export').set('Cookie', first.owner.cookieHeader)
    expect(malformedResponse.status).toBe(404)
    expect(await readAuditRows(first.businessId)).toEqual([])
  })
})

describe('DELETE /api/customers/:customerId', () => {
  it('deletes nothing when the typed name does not match', async () => {
    const staff = await createBusinessWithStaff('mismatch')
    const { customerId, conversationId } = await createCustomerWithEverything(staff)

    const response = await request(app)
      .delete(`/api/customers/${customerId}`)
      .set('Cookie', staff.owner.cookieHeader)
      .send({ customerName: 'Somebody Else' })

    expect(response.status).toBe(400)
    expect((await countRowsForConversation(conversationId)).messages).toBe(2)
    expect(await readAuditRows(staff.businessId)).toEqual([])
  })

  it('deletes the customer and every row about them, keeps everyone else, and records the counts', async () => {
    const staff = await createBusinessWithStaff('erase')
    const { customerId, conversationId, sessionToken, labelId } = await createCustomerWithEverything(staff)
    const other = await createCustomerWithEverything(staff, 'Visitor Bob')
    const otherCountsBefore = await countRowsForConversation(other.conversationId)
    await pool.query(
      `INSERT INTO jobs (business_id, queue_name, payload, run_at)
       VALUES ($1, 'autopilot_reply', $2, now() + interval '1 hour')`,
      [staff.businessId, { conversationId, customerMessageId: customerId }],
    )

    const response = await request(app)
      .delete(`/api/customers/${customerId}`)
      .set('Cookie', staff.admin.cookieHeader)
      .send({ customerName: '  Visitor Ada ' })

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ conversationCount: 1, messageCount: 2 })
    expect(await countRowsForConversation(conversationId)).toEqual(
      Object.fromEntries(CUSTOMER_DATA_TABLES.map((tableName) => [tableName, 0])),
    )
    const leftovers = await pool.query(
      `SELECT (SELECT count(*)::int FROM customers WHERE id = $1) AS customer_count,
              (SELECT count(*)::int FROM widget_sessions WHERE customer_id = $1) AS session_count,
              (SELECT count(*)::int FROM message_draft_revisions
                WHERE business_id = $2 AND input_body = 'It ships today.') AS revision_count`,
      [customerId, staff.businessId],
    )
    // Bob's revision is the one left.
    expect(leftovers.rows[0]).toEqual({ customer_count: 0, session_count: 0, revision_count: 1 })
    expect(await countRowsForConversation(other.conversationId)).toEqual(otherCountsBefore)
    expect((await pool.query('SELECT count(*)::int AS user_count FROM users WHERE business_id = $1', [staff.businessId])).rows[0].user_count).toBe(3)
    expect((await pool.query('SELECT count(*)::int AS label_count FROM labels WHERE id = $1', [labelId])).rows[0].label_count).toBe(1)

    const jobResult = await pool.query(`SELECT status FROM jobs WHERE queue_name = 'autopilot_reply' AND business_id = $1`, [staff.businessId])
    expect(jobResult.rows.map((row) => row.status)).toEqual(['cancelled'])
    const widgetResponse = await request(app).get('/api/widget/session').set('Authorization', `Bearer ${sessionToken}`)
    expect(widgetResponse.status).toBe(401)

    expect(await readAuditRows(staff.businessId)).toEqual([
      {
        action: 'customer_deleted',
        actor_user_id: staff.admin.userId,
        customer_id: customerId,
        details: { conversationCount: 1, messageCount: 2 },
      },
    ])
  })

  it('is refused to agents and needs the typed name', async () => {
    const staff = await createBusinessWithStaff('agentdelete')
    const { customerId } = await createCustomerWithEverything(staff)

    const agentResponse = await request(app)
      .delete(`/api/customers/${customerId}`)
      .set('Cookie', staff.agent.cookieHeader)
      .send({ customerName: 'Visitor Ada' })
    expect(agentResponse.status).toBe(403)
    const emptyNameResponse = await request(app).delete(`/api/customers/${customerId}`).set('Cookie', staff.owner.cookieHeader).send({})
    expect(emptyNameResponse.status).toBe(400)
    expect((await pool.query('SELECT count(*)::int AS customer_count FROM customers WHERE id = $1', [customerId])).rows[0].customer_count).toBe(1)
  })
})

describe('workspace deletion', () => {
  const DELETION_PATH = '/api/business/deletion'

  it('is for the owner only, with the right workspace name and password', async () => {
    const staff = await createBusinessWithStaff('guarded')
    const rightBody = { businessName: 'guarded Shop', password: TEST_PASSWORD }

    expect((await request(app).post(DELETION_PATH).set('Cookie', staff.admin.cookieHeader).send(rightBody)).status).toBe(403)
    expect((await request(app).post(DELETION_PATH).set('Cookie', staff.agent.cookieHeader).send(rightBody)).status).toBe(403)
    const wrongPassword = await request(app)
      .post(DELETION_PATH)
      .set('Cookie', staff.owner.cookieHeader)
      .send({ ...rightBody, password: 'not-the-password' })
    expect(wrongPassword.status).toBe(403)
    const wrongName = await request(app)
      .post(DELETION_PATH)
      .set('Cookie', staff.owner.cookieHeader)
      .send({ ...rightBody, businessName: 'Another Shop' })
    expect(wrongName.status).toBe(403)
    const missing = await request(app).post(DELETION_PATH).set('Cookie', staff.owner.cookieHeader).send({})
    expect(missing.status).toBe(400)

    const statusResponse = await request(app).get(DELETION_PATH).set('Cookie', staff.admin.cookieHeader)
    expect(statusResponse.body.deletion).toEqual({ deletionRequestedAt: null, deletionDueAt: null })
    expect(await readAuditRows(staff.businessId)).toEqual([])
  })

  it('waits 14 days with the widget off, shows the date to all staff, and can be cancelled', async () => {
    const staff = await createBusinessWithStaff('closing')
    const widgetKey = await readWidgetKey(staff.businessId)
    const openSession = await startWidgetSession(widgetKey)
    const startedAt = Date.now()

    const scheduleResponse = await request(app)
      .post(DELETION_PATH)
      .set('Cookie', staff.owner.cookieHeader)
      .send({ businessName: 'closing Shop', password: TEST_PASSWORD })

    expect(scheduleResponse.status).toBe(202)
    const deletionDueAt = new Date(scheduleResponse.body.deletion.deletionDueAt).getTime()
    expect(deletionDueAt - startedAt).toBeGreaterThan((WORKSPACE_DELETION_WAIT_SECONDS - 60) * 1000)
    expect(deletionDueAt - startedAt).toBeLessThan((WORKSPACE_DELETION_WAIT_SECONDS + 60) * 1000)

    const agentMe = await request(app).get('/api/authentication/me').set('Cookie', staff.agent.cookieHeader)
    expect(agentMe.body.business.deletionDueAt).toBe(scheduleResponse.body.deletion.deletionDueAt)
    expect((await startWidgetSession(widgetKey)).status).toBe(403)
    const openSessionResponse = await request(app)
      .get('/api/widget/session')
      .set('Authorization', `Bearer ${openSession.body.sessionToken}`)
    expect(openSessionResponse.status).toBe(401)

    const again = await request(app)
      .post(DELETION_PATH)
      .set('Cookie', staff.owner.cookieHeader)
      .send({ businessName: 'closing Shop', password: TEST_PASSWORD })
    expect(again.status).toBe(409)
    expect((await request(app).delete(DELETION_PATH).set('Cookie', staff.admin.cookieHeader)).status).toBe(403)

    const cancelResponse = await request(app).delete(DELETION_PATH).set('Cookie', staff.owner.cookieHeader)
    expect(cancelResponse.status).toBe(200)
    expect(cancelResponse.body.deletion).toEqual({ deletionRequestedAt: null, deletionDueAt: null })
    expect((await startWidgetSession(widgetKey)).status).toBe(201)
    expect((await request(app).delete(DELETION_PATH).set('Cookie', staff.owner.cookieHeader)).status).toBe(409)

    expect((await readAuditRows(staff.businessId)).map((row) => [row.action, row.actor_user_id])).toEqual([
      ['workspace_deletion_scheduled', staff.owner.userId],
      ['workspace_deletion_cancelled', staff.owner.userId],
    ])
  })

  it('deletes the whole workspace once the date has passed, and keeps the audit record', async () => {
    const staff = await createBusinessWithStaff('doomed')
    const survivor = await createBusinessWithStaff('survivor')
    await createCustomerWithEverything(staff)
    await createCustomerWithEverything(survivor)
    await pool.query(
      `UPDATE businesses SET deletion_requested_at = now() - interval '15 days', deletion_due_at = now() - interval '1 day'
       WHERE id = $1`,
      [staff.businessId],
    )
    const queue = createWorkspaceDeletionQueue({ logger: SILENT_LOGGER })

    await queue.sweep()
    const jobRows = (
      await pool.query(`SELECT id, business_id, payload FROM jobs WHERE queue_name = $1`, [WORKSPACE_DELETION_QUEUE_NAME])
    ).rows
    expect(jobRows).toHaveLength(1)
    expect(jobRows[0].business_id).toBeNull()
    expect(jobRows[0].payload).toEqual({ businessId: staff.businessId })

    await queue.handle({ id: jobRows[0].id, payload: jobRows[0].payload })

    for (const tableName of ['businesses', 'users', 'customers', 'conversations', 'messages', 'ai_runs']) {
      const column = tableName === 'businesses' ? 'id' : 'business_id'
      const result = await pool.query(`SELECT count(*)::int AS row_count FROM ${tableName} WHERE ${column} = $1`, [staff.businessId])
      expect([tableName, result.rows[0].row_count]).toEqual([tableName, 0])
    }
    const survivorCount = await pool.query('SELECT count(*)::int AS message_count FROM messages WHERE business_id = $1', [survivor.businessId])
    expect(survivorCount.rows[0].message_count).toBe(2)
    expect(await readAuditRows(staff.businessId)).toEqual([
      {
        action: 'workspace_deleted',
        actor_user_id: null,
        customer_id: null,
        details: { staffCount: 3, customerCount: 1, conversationCount: 1, messageCount: 2 },
      },
    ])
  })

  it('leaves a workspace alone when its deletion was cancelled or is not due yet', async () => {
    const staff = await createBusinessWithStaff('spared')
    const queue = createWorkspaceDeletionQueue({ logger: SILENT_LOGGER })
    await pool.query(
      `UPDATE businesses SET deletion_requested_at = now(), deletion_due_at = now() + interval '1 day' WHERE id = $1`,
      [staff.businessId],
    )

    await queue.sweep()
    await queue.handle({ id: '1', payload: { businessId: staff.businessId } })

    const jobCount = await pool.query('SELECT count(*)::int AS job_count FROM jobs WHERE queue_name = $1', [WORKSPACE_DELETION_QUEUE_NAME])
    expect(jobCount.rows[0].job_count).toBe(0)
    expect((await pool.query('SELECT count(*)::int AS business_count FROM businesses WHERE id = $1', [staff.businessId])).rows[0].business_count).toBe(1)
  })

  it('formats the deletion date the European way for the email', () => {
    expect(formatEuropeanDate(new Date('2027-03-05T23:30:00Z'))).toBe('05/03/2027')
  })
})

describe('audit log', () => {
  it('lists the workspace\'s own entries to owners and admins, newest first', async () => {
    const staff = await createBusinessWithStaff('auditlist')
    const other = await createBusinessWithStaff('auditother')
    const { customerId } = await createCustomerWithEverything(staff)
    const otherCustomer = await createCustomerWithEverything(other)
    await request(app).post(`/api/customers/${customerId}/export`).set('Cookie', staff.owner.cookieHeader)
    await request(app)
      .delete(`/api/customers/${customerId}`)
      .set('Cookie', staff.admin.cookieHeader)
      .send({ customerName: 'Visitor Ada' })
    await request(app).post(`/api/customers/${otherCustomer.customerId}/export`).set('Cookie', other.owner.cookieHeader)

    const response = await request(app).get('/api/data-requests').set('Cookie', staff.admin.cookieHeader)

    expect(response.status).toBe(200)
    expect(response.body.entries.map((entry) => [entry.action, entry.actorName, entry.customerId])).toEqual([
      ['customer_deleted', 'Test admin', customerId],
      ['customer_exported', 'Olivia Owner', customerId],
    ])
    expect((await request(app).get('/api/data-requests').set('Cookie', staff.agent.cookieHeader)).status).toBe(403)
  })

  it('never lets a row change, and the sweep deletes rows older than 2 years', async () => {
    const staff = await createBusinessWithStaff('retention')
    await pool.query(
      `INSERT INTO data_request_audit_log (business_id, action, created_at)
       VALUES ($1, 'workspace_deletion_cancelled', now() - interval '731 days'),
              ($1, 'workspace_deletion_scheduled', now() - interval '700 days')`,
      [staff.businessId],
    )
    await expect(pool.query(`UPDATE data_request_audit_log SET details = '{"x": 1}'`)).rejects.toThrow('append-only')

    await createWorkspaceDeletionQueue({ logger: SILENT_LOGGER }).sweep()

    expect((await readAuditRows(staff.businessId)).map((row) => row.action)).toEqual(['workspace_deletion_scheduled'])
  })
})
