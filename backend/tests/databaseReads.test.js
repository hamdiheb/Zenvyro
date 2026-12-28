import { jest } from '@jest/globals'
import { Client } from 'pg'
import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { runInTransaction } from '../src/db/runInTransaction.js'
import { appendMessageInTransaction } from '../src/services/conversationMessagesService.js'
import { getActiveConfigForBusiness } from '../src/modules/businessConfig/businessConfigService.js'
import { configSnapshotCache } from '../src/modules/businessConfig/configSnapshotCache.js'
import { claimNextJob } from '../src/repositories/jobsRepository.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase, ownerPool } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'

// What the busiest queries cost (#186, #187, #188): how often they run and how Postgres runs them.

const HEAVY_READ = 'AS last_message_preview'

beforeAll(prepareTestDatabase)
beforeEach(() => clearTestDatabase())
afterEach(() => jest.restoreAllMocks())
afterAll(closeTestDatabase)

async function setUp(status = 'open') {
  const business = await createBusinessWithStaff('reads')
  const { rows } = await pool.query(
    `WITH customer AS (INSERT INTO customers (business_id, name) VALUES ($1, 'Reads Customer') RETURNING id)
     INSERT INTO conversations (business_id, customer_id, status, mode, resolved_at)
     SELECT $1, id, $2, 'human', CASE WHEN $2::text = 'resolved' THEN now() END FROM customer
     RETURNING id, customer_id`,
    [business.businessId, status],
  )
  return { ...business, conversationId: rows[0].id, customerId: rows[0].customer_id }
}

// The SQL texts sent to Postgres while work() runs.
async function recordQueries(work) {
  const spy = jest.spyOn(Client.prototype, 'query')
  await work()
  const texts = spy.mock.calls.map(([query]) => (typeof query === 'string' ? query : query?.text ?? ''))
  spy.mockRestore()
  return texts
}

const countHeavyReads = (texts) => texts.filter((text) => text.includes(HEAVY_READ)).length

// Sequential scans off: on an almost empty table Postgres would not use any index.
async function explain(sql, parameters) {
  const client = await ownerPool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SET LOCAL enable_seqscan = off')
    await client.query('SET LOCAL enable_bitmapscan = off')
    const { rows } = await client.query(`EXPLAIN ${sql}`, parameters)
    return rows.map((row) => row['QUERY PLAN']).join('\n')
  } finally {
    await client.query('ROLLBACK')
    client.release()
  }
}

describe('one heavy conversation read per command (#186)', () => {
  it('reads it once when a customer message reopens a resolved conversation', async () => {
    const { businessId, conversationId, customerId } = await setUp('resolved')
    let result
    const texts = await recordQueries(async () => {
      result = await runInTransaction((client) =>
        appendMessageInTransaction(client, { businessId, conversationId, senderType: 'customer', senderId: customerId, body: 'Hello again' }),
      )
    })
    expect(countHeavyReads(texts)).toBe(1)
    expect(result.conversation).toMatchObject({ status: 'open', resolvedAt: null, lastMessage: { preview: 'Hello again' } })
  })

  it('reads it once for a status change by staff', async () => {
    const { owner, conversationId } = await setUp()
    const texts = await recordQueries(async () => {
      const response = await request(app).patch(`/api/conversations/${conversationId}`).set('Cookie', owner.cookieHeader).send({ status: 'pending' })
      expect(response.body.conversation.status).toBe('pending')
    })
    expect(countHeavyReads(texts)).toBe(1)
  })

  it('does not fetch the settings snapshot when it is cached', async () => {
    const { businessId } = await setUp()
    configSnapshotCache.clear()
    const first = await getActiveConfigForBusiness({ businessId })
    let second
    const texts = await recordQueries(async () => {
      second = await getActiveConfigForBusiness({ businessId })
    })
    expect(second).toEqual(first)
    expect(texts).toHaveLength(1)
    expect(texts[0]).not.toContain('snapshot')
  })
})

describe('messages and events come from their index in order (#187)', () => {
  it('sorts nothing', async () => {
    const { businessId, conversationId } = await setUp()
    const messagesPlan = await explain(
      `SELECT id, body FROM messages WHERE business_id = $1 AND conversation_id = $2 ORDER BY created_at DESC, id DESC LIMIT 20`,
      [businessId, conversationId],
    )
    expect(messagesPlan).toContain('messages_business_conversation_newest_idx')
    expect(messagesPlan).not.toContain('Sort')
    const eventsPlan = await explain(
      `SELECT id FROM conversation_events WHERE business_id = $1 AND conversation_id = $2 AND id < 100 ORDER BY id DESC LIMIT 20`,
      [businessId, conversationId],
    )
    expect(eventsPlan).toContain('conversation_events_newest_idx')
    expect(eventsPlan).not.toContain('Sort')
  })

  it('pages the events from new to old', async () => {
    const { owner, businessId, conversationId } = await setUp()
    await pool.query(
      `INSERT INTO conversation_events (business_id, conversation_id, event_type, actor_type, details)
       SELECT $1, $2, 'assigned', 'system', jsonb_build_object('number', step) FROM generate_series(1, 25) AS step ORDER BY step`,
      [businessId, conversationId],
    )
    const readPage = (query) => request(app).get(`/api/conversations/${conversationId}/events`).query(query).set('Cookie', owner.cookieHeader)
    const numbersOf = (response) => response.body.events.map((event) => event.details.number)

    const newest = await readPage({})
    expect(numbersOf(newest)).toEqual(Array.from({ length: 20 }, (_value, index) => index + 6))
    const older = await readPage({ cursor: newest.body.nextCursor })
    expect(numbersOf(older)).toEqual([1, 2, 3, 4, 5])
    expect(older.body.nextCursor).toBeNull()
    expect((await readPage({ cursor: 'abc' })).status).toBe(400)
  })
})

describe('claiming a job with a long backlog (#188)', () => {
  const claim = () => claimNextJob(pool, { queueName: 'backlog', workerId: 'test', leaseMilliseconds: 60_000, perBusinessConcurrency: 2 })

  it('skips a business at its limit, takes the next one, and counts the running jobs only once', async () => {
    const busy = await createBusinessWithStaff('busy')
    const quiet = await createBusinessWithStaff('quiet')
    await pool.query(
      `INSERT INTO jobs (queue_name, business_id, payload, priority, run_at, maximum_attempt_count)
       SELECT 'backlog', $1, '{}', 100, now() - interval '1 hour', 3 FROM generate_series(1, 10000)`,
      [busy.businessId],
    )
    await pool.query(
      `INSERT INTO jobs (queue_name, business_id, payload, priority, run_at, maximum_attempt_count)
       VALUES ('backlog', $1, '{}', 100, now() - interval '1 minute', 3), ('backlog', NULL, '{}', 100, now() - interval '1 second', 3)`,
      [quiet.businessId],
    )
    const claimedBusinessIds = []
    for (let turn = 0; turn < 5; turn += 1) {
      claimedBusinessIds.push((await claim())?.business_id)
    }
    expect(claimedBusinessIds).toEqual([busy.businessId, busy.businessId, quiet.businessId, null, undefined])
  })
})
