import request from 'supertest'
import { createHash, randomUUID } from 'node:crypto'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase } from './helpers/databaseTestHelper.js'
import { createMaintenanceQueue } from '../src/jobs/maintenanceJob.js'
import { MAINTENANCE_QUEUE_NAME } from '../src/jobs/queueNames.js'
import { createContainer } from '../src/bootstrap/createContainer.js'
import { noopRealtimePublisher } from '../src/realtime/realtimePublisher.js'

// Retention and clean-up (#210): what has passed its keeping time is deleted, and nothing else.

const SILENT_LOGGER = { info() {}, warn() {}, error() {} }
const RETENTION_PATH = '/api/business/retention'

beforeAll(prepareTestDatabase)
beforeEach(() => clearTestDatabase())
afterAll(closeTestDatabase)

function buildQueue(options = {}) {
  const publishedEvents = []
  const queue = createMaintenanceQueue({
    realtimePublisher: { publish: (events) => publishedEvents.push(...events) },
    logger: SILENT_LOGGER,
    ...options,
  })
  return { queue, publishedEvents }
}

async function insertRow(sql, parameters) {
  return (await pool.query(`${sql} RETURNING id`, parameters)).rows[0].id
}

const newTokenHash = () => createHash('sha256').update(randomUUID()).digest('hex')

function insertCustomer(businessId, name = 'Visitor') {
  return insertRow('INSERT INTO customers (business_id, name) VALUES ($1, $2)', [businessId, name])
}

// resolvedAgo: a Postgres interval such as '25 months', or null for an open conversation.
async function insertConversation(businessId, customerId, resolvedAgo) {
  const conversationId = await insertRow(
    `INSERT INTO conversations (business_id, customer_id, status, resolved_at, last_message_at, created_at)
     VALUES ($1, $2, CASE WHEN $3::text IS NULL THEN 'open' ELSE 'resolved' END, now() - $3::interval,
             now() - interval '40 months', now() - interval '40 months')`,
    [businessId, customerId, resolvedAgo],
  )
  await pool.query(`INSERT INTO messages (business_id, conversation_id, sender_type, body) VALUES ($1, $2, 'ai', 'Hi')`, [
    businessId,
    conversationId,
  ])
  return conversationId
}

async function readIds(tableName) {
  return (await pool.query(`SELECT id FROM ${tableName}`)).rows.map((row) => row.id).sort()
}

describe('the maintenance queue', () => {
  it('runs in the worker, and a sweep adds one job at a time', async () => {
    expect(createContainer().createJobHandlers({ realtimePublisher: noopRealtimePublisher })).toHaveProperty(MAINTENANCE_QUEUE_NAME)
    const { queue } = buildQueue()
    await queue.sweep()
    await queue.sweep()
    const jobs = await pool.query('SELECT queue_name, status FROM jobs')
    expect(jobs.rows).toEqual([{ queue_name: MAINTENANCE_QUEUE_NAME, status: 'queued' }])
  })

  it('empties AI payloads after 30 days and keeps the counts', async () => {
    const { businessId } = (await createBusinessWithStaff('payloads')).owner
    const insertRun = (age) =>
      insertRow(
        `INSERT INTO ai_runs (business_id, purpose, status, provider, model, prompt_version, input_tokens,
                              request_payload, response_payload, created_at)
         VALUES ($1, 'draft_review', 'succeeded', 'test', 'test', 'v1', 12, '{"prompt": 1}', '{"answer": 2}', now() - $2::interval)`,
        [businessId, age],
      )
    const oldId = await insertRun('31 days')
    const recentId = await insertRun('29 days')

    await buildQueue().queue.handle({})

    const rows = (await pool.query('SELECT * FROM ai_runs')).rows
    const byId = Object.fromEntries(rows.map((row) => [row.id, row]))
    expect(byId[oldId]).toMatchObject({ request_payload: null, response_payload: null, input_tokens: 12 })
    expect(byId[oldId].payloads_purged_at).toBeInstanceOf(Date)
    expect(byId[recentId]).toMatchObject({ request_payload: { prompt: 1 }, response_payload: { answer: 2 }, payloads_purged_at: null })
  })

  it('deletes finished jobs after 14 days, in batches, and never a waiting one', async () => {
    const insertJob = (status, finishedAgo) =>
      insertRow(
        `INSERT INTO jobs (queue_name, status, finished_at, created_at)
         VALUES ('test', $1, now() - $2::interval, now() - interval '60 days')`,
        [status, finishedAgo],
      )
    for (const status of ['succeeded', 'failed', 'cancelled', 'superseded', 'succeeded']) {
      await insertJob(status, '15 days')
    }
    const kept = [await insertJob('succeeded', '13 days'), await insertJob('queued', null)]

    await buildQueue({ batchSize: 2 }).queue.handle({})

    expect(await readIds('jobs')).toEqual(kept.sort())
  })

  it('deletes expired sessions, widget sessions, links and month-old invitations, and keeps live ones', async () => {
    const staff = await createBusinessWithStaff('expiry')
    const { businessId, userId } = staff.owner
    const liveSessionIds = await readIds('sessions')
    // expiresIn: a Postgres interval, negative when expired.
    const insertExpiring = (tableName, columns, values, expiresIn) =>
      insertRow(
        `INSERT INTO ${tableName} (${columns.join(', ')}, token_hash, created_at, expires_at)
         VALUES (${columns.map((_column, index) => `$${index + 3}`).join(', ')}, $1, now() - interval '90 days', now() + $2::interval)`,
        [newTokenHash(), expiresIn, ...values],
      )
    const tables = [
      ['widget_sessions', ['business_id', 'visitor_name'], [businessId, 'Never wrote']],
      ['password_reset_tokens', ['business_id', 'user_id'], [businessId, userId]],
      ['email_change_tokens', ['business_id', 'user_id', 'new_email'], [businessId, userId, 'new@example.test']],
    ]
    await insertExpiring('sessions', ['user_id'], [userId], '-1 minute')
    const keptIds = {}
    for (const [tableName, columns, values] of tables) {
      const expiredId = await insertExpiring(tableName, columns, values, '-1 minute')
      if (columns.includes('user_id')) {
        // One open token per user: the expired one was used.
        await pool.query(`UPDATE ${tableName} SET used_at = now() WHERE id = $1`, [expiredId])
      }
      keptIds[tableName] = [await insertExpiring(tableName, columns, values, '1 day')]
    }
    const insertInvitation = (email, expiresIn) =>
      insertExpiring('user_invitations', ['business_id', 'email', 'role'], [businessId, email, 'agent'], expiresIn)
    await insertInvitation('old@example.test', '-31 days')
    // Still listed on the Team page, to send again.
    keptIds.user_invitations = [await insertInvitation('recent@example.test', '-29 days')]

    await buildQueue().queue.handle({})

    expect(await readIds('sessions')).toEqual(liveSessionIds)
    for (const [tableName, ids] of Object.entries(keptIds)) {
      expect({ tableName, ids: await readIds(tableName) }).toEqual({ tableName, ids })
    }
  })

  it('deletes resolved conversations past the time of their own business, and customers left without any', async () => {
    const standard = (await createBusinessWithStaff('standard')).owner
    const short = (await createBusinessWithStaff('short')).owner
    await pool.query('UPDATE businesses SET conversation_retention_months = 3 WHERE id = $1', [short.businessId])

    const goneCustomer = await insertCustomer(standard.businessId, 'Gone')
    const goneConversation = await insertConversation(standard.businessId, goneCustomer, '25 months')
    const returningCustomer = await insertCustomer(standard.businessId, 'Returning')
    const oldOfReturning = await insertConversation(standard.businessId, returningCustomer, '25 months')
    const kept = [
      await insertConversation(standard.businessId, returningCustomer, '23 months'),
      // Never resolved, however old.
      await insertConversation(standard.businessId, returningCustomer, null),
    ]
    const shortCustomer = await insertCustomer(short.businessId, 'Short')
    const shortConversation = await insertConversation(short.businessId, shortCustomer, '4 months')
    // A customer that staff added and who has no conversation yet stays.
    const newCustomer = await insertCustomer(standard.businessId, 'New')

    const { queue, publishedEvents } = buildQueue({ conversationBatchSize: 2 })
    await queue.handle({})

    expect(await readIds('conversations')).toEqual([...kept].sort())
    expect(await readIds('customers')).toEqual([returningCustomer, newCustomer].sort())
    expect((await pool.query('SELECT count(*)::int AS count FROM messages')).rows[0].count).toBe(2)
    expect(publishedEvents.map((event) => event.conversationId).sort()).toEqual(
      [goneConversation, oldOfReturning, shortConversation].sort(),
    )
    expect(new Set(publishedEvents.map((event) => event.type))).toEqual(new Set(['conversation.deleted']))
  })

  it('skips a conversation somebody is writing in, and deletes it on the next run', async () => {
    const { businessId } = (await createBusinessWithStaff('locked')).owner
    const conversationId = await insertConversation(businessId, await insertCustomer(businessId), '25 months')
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('SELECT id FROM conversations WHERE id = $1 FOR UPDATE', [conversationId])
      await buildQueue().queue.handle({})
      expect(await readIds('conversations')).toEqual([conversationId])
    } finally {
      await client.query('ROLLBACK')
      client.release()
    }
    await buildQueue().queue.handle({})
    expect(await readIds('conversations')).toEqual([])
  })

  it('finishes the other steps when one fails, then reports the failure', async () => {
    await insertRow(`INSERT INTO jobs (queue_name, status, finished_at) VALUES ('test', 'succeeded', now() - $1::interval)`, ['15 days'])
    const databaseExecutor = {
      query: (sql, parameters) =>
        sql.includes('ai_runs') ? Promise.reject(new Error('Broken')) : pool.query(sql, parameters),
    }
    await expect(buildQueue({ databaseExecutor }).queue.handle({})).rejects.toThrow('ai_runs payloads')
    expect(await readIds('jobs')).toEqual([])
  })
})

describe('/api/business/retention', () => {
  const send = (method, path, person) => request(app)[method](path).set('Cookie', person.cookieHeader)

  it('starts at 24 months; only the owner changes it, and the change is recorded', async () => {
    const staff = await createBusinessWithStaff('settings')
    const body = { conversationRetentionMonths: 12 }
    expect((await send('get', RETENTION_PATH, staff.admin)).body).toEqual({ retention: { conversationRetentionMonths: 24 } })
    expect((await send('get', RETENTION_PATH, staff.agent)).status).toBe(403)
    expect((await send('put', RETENTION_PATH, staff.admin).send(body)).status).toBe(403)

    const response = await send('put', RETENTION_PATH, staff.owner).send(body)
    expect(response.status).toBe(200)
    expect(response.body).toEqual({ retention: body })
    // Saving the same value again records nothing.
    await send('put', RETENTION_PATH, staff.owner).send(body)

    const log = (await send('get', '/api/data-requests', staff.owner)).body.entries
    expect(log.map(({ action, actorUserId, details }) => ({ action, actorUserId, details }))).toEqual([
      { action: 'conversation_retention_changed', actorUserId: staff.owner.userId, details: { fromMonths: 24, toMonths: 12 } },
    ])
  })

  it.each([0, 121, 1.5, '12', null])('refuses %p months', async (conversationRetentionMonths) => {
    const { owner } = await createBusinessWithStaff('limits')
    expect((await send('put', RETENTION_PATH, owner).send({ conversationRetentionMonths })).status).toBe(400)
  })

  it('previews how many conversations a time would delete, for this business only', async () => {
    const { owner } = await createBusinessWithStaff('preview')
    const { owner: otherOwner } = await createBusinessWithStaff('bystander')
    await insertConversation(owner.businessId, await insertCustomer(owner.businessId), '13 months')
    await insertConversation(otherOwner.businessId, await insertCustomer(otherOwner.businessId), '13 months')

    expect((await send('get', `${RETENTION_PATH}/preview?months=12`, owner)).body).toEqual({ conversationCount: 1 })
    expect((await send('get', `${RETENTION_PATH}/preview?months=24`, owner)).body).toEqual({ conversationCount: 0 })
    expect((await send('get', `${RETENTION_PATH}/preview`, owner)).status).toBe(400)
  })
})
