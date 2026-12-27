import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'

// The analytics numbers (#215): exact counts over a range of UTC days, for owners and admins.

beforeAll(prepareTestDatabase)
beforeEach(clearTestDatabase)
afterAll(closeTestDatabase)

const RANGE = '?from=2027-03-01&to=2027-03-07'

async function addCustomer(businessId) {
  return (await pool.query("INSERT INTO customers (business_id, name) VALUES ($1, 'Visitor') RETURNING id", [businessId])).rows[0].id
}

// Times are written as "2027-03-02T10:00:00Z" text. replies: [[senderType, secondsAfterFirstMessage]].
async function addConversation(staff, { createdAt, replies = [], resolvedAt = null }) {
  const customerId = await addCustomer(staff.businessId)
  const conversationId = (
    await pool.query(
      `INSERT INTO conversations (business_id, customer_id, created_at, resolved_at, status) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [staff.businessId, customerId, createdAt, resolvedAt, resolvedAt ? 'resolved' : 'open'],
    )
  ).rows[0].id
  await pool.query(
    `INSERT INTO messages (business_id, conversation_id, sender_type, sender_customer_id, body, created_at)
     VALUES ($1, $2, 'customer', $3, 'Hello', $4)`,
    [staff.businessId, conversationId, customerId, createdAt],
  )
  for (const [senderType, seconds] of replies) {
    const senderUserId = senderType === 'agent' ? staff.agent.userId : null
    await pool.query(
      `INSERT INTO messages (business_id, conversation_id, sender_type, sender_user_id, body, created_at)
       VALUES ($1, $2, $3, $4, 'Reply', $5::timestamptz + make_interval(secs => $6))`,
      [staff.businessId, conversationId, senderType, senderUserId, createdAt, seconds],
    )
  }
  return conversationId
}

async function addEvent(staff, conversationId, { type, actor = 'ai', details = {}, createdAt }) {
  await pool.query(
    `INSERT INTO conversation_events (business_id, conversation_id, event_type, actor_type, actor_user_id, details, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [staff.businessId, conversationId, type, actor, actor === 'agent' ? staff.agent.userId : null, JSON.stringify(details), createdAt],
  )
}

const read = (person, query = RANGE) => request(app).get(`/api/analytics${query}`).set('Cookie', person.cookieHeader)

describe('access and range', () => {
  it('is for owners and admins, not agents or visitors', async () => {
    const staff = await createBusinessWithStaff('stats')
    expect((await read(staff.owner)).status).toBe(200)
    expect((await read(staff.admin)).status).toBe(200)
    expect((await read(staff.agent)).status).toBe(403)
    expect((await request(app).get('/api/analytics')).status).toBe(401)
  })

  it.each([
    ['a bad date', '?from=15/03/2027'],
    ['an impossible date', '?from=2027-02-30'],
    ['from after to', '?from=2027-03-09&to=2027-03-01'],
    ['more than a year', '?from=2026-01-01&to=2027-03-01'],
  ])('refuses %s', async (_name, query) => {
    const staff = await createBusinessWithStaff('stats')
    expect((await read(staff.owner, query)).status).toBe(400)
  })

  it('defaults to the last 30 days, with a row for every day', async () => {
    const staff = await createBusinessWithStaff('stats')
    const body = (await read(staff.owner, '')).body
    expect(body.volume.days).toHaveLength(30)
    expect(body.volume.created).toBe(0)
    expect(body.firstReplySeconds).toEqual({ measured: 0, median: null, p90: null })
    expect(body.csat.average).toBeNull()
  })
})

describe('the numbers', () => {
  it('counts volume per day inside the range only', async () => {
    const staff = await createBusinessWithStaff('stats')
    await addConversation(staff, { createdAt: '2027-03-02T10:00:00Z' })
    await addConversation(staff, { createdAt: '2027-03-02T23:59:59Z', resolvedAt: '2027-03-03T08:00:00Z' })
    await addConversation(staff, { createdAt: '2027-03-07T23:59:59Z' })
    await addConversation(staff, { createdAt: '2027-03-08T00:00:00Z' })
    await addConversation(staff, { createdAt: '2027-02-28T23:59:59Z' })
    const { volume } = (await read(staff.owner)).body
    expect(volume.days).toHaveLength(7)
    expect(volume.created).toBe(3)
    expect(volume.resolved).toBe(1)
    expect(volume.days.find((day) => day.day === '2027-03-02')).toEqual({ day: '2027-03-02', created: 2, resolved: 0 })
    expect(volume.days.find((day) => day.day === '2027-03-03')).toEqual({ day: '2027-03-03', created: 0, resolved: 1 })
  })

  it('measures the first reply of the AI or a person, and the time to resolve', async () => {
    const staff = await createBusinessWithStaff('stats')
    await addConversation(staff, { createdAt: '2027-03-02T10:00:00Z', replies: [['ai', 10], ['agent', 500]], resolvedAt: '2027-03-02T11:00:00Z' })
    await addConversation(staff, { createdAt: '2027-03-03T10:00:00Z', replies: [['agent', 90]], resolvedAt: '2027-03-03T12:00:00Z' })
    await addConversation(staff, { createdAt: '2027-03-04T10:00:00Z', replies: [['system', 5]] })
    await addConversation(staff, { createdAt: '2027-03-05T10:00:00Z' })
    const body = (await read(staff.owner)).body
    expect(body.firstReplySeconds).toEqual({ measured: 2, median: 50, p90: 82 })
    expect(body.resolutionSeconds).toEqual({ measured: 2, median: 5400, p90: 6840 })
  })

  it('splits resolved conversations into AI only and with a person', async () => {
    const staff = await createBusinessWithStaff('stats')
    await addConversation(staff, { createdAt: '2027-03-02T10:00:00Z', replies: [['ai', 10]], resolvedAt: '2027-03-02T11:00:00Z' })
    await addConversation(staff, { createdAt: '2027-03-02T10:00:00Z', replies: [['ai', 10]], resolvedAt: '2027-03-02T11:00:00Z' })
    await addConversation(staff, { createdAt: '2027-03-03T10:00:00Z', replies: [['ai', 10], ['agent', 60]], resolvedAt: '2027-03-03T12:00:00Z' })
    expect((await read(staff.owner)).body.resolvedBy).toEqual({ aiOnly: 2, withPerson: 1 })
  })

  it('counts hand-overs by reason, with plain labels, and keeps old and staff ones apart', async () => {
    const staff = await createBusinessWithStaff('stats')
    const conversationId = await addConversation(staff, { createdAt: '2027-03-02T10:00:00Z' })
    const when = '2027-03-02T10:05:00Z'
    await addEvent(staff, conversationId, { type: 'escalated', details: { escalationReason: 'x', escalationCode: 'human_request' }, createdAt: when })
    await addEvent(staff, conversationId, { type: 'escalated', details: { escalationReason: 'x', escalationCode: 'human_request' }, createdAt: when })
    await addEvent(staff, conversationId, {
      type: 'escalated', details: { escalationReason: 'x', escalationCode: 'keyword_rule', escalationKeyword: 'refund' }, createdAt: when,
    })
    await addEvent(staff, conversationId, { type: 'mode_changed', details: { escalationReason: 'y', escalationCode: 'low_confidence' }, createdAt: when })
    await addEvent(staff, conversationId, { type: 'escalated', details: { escalationReason: 'old' }, createdAt: when })
    await addEvent(staff, conversationId, { type: 'escalated', actor: 'agent', details: { escalationReason: 'mine' }, createdAt: when })
    await addEvent(staff, conversationId, { type: 'mode_changed', actor: 'agent', details: { reason: 'takeover' }, createdAt: when })
    await addEvent(staff, conversationId, { type: 'escalated', details: { escalationCode: 'ai_failed' }, createdAt: '2027-03-09T10:00:00Z' })
    const { escalations, rules } = (await read(staff.owner)).body
    expect(escalations.total).toBe(6)
    expect(escalations.reasons[0]).toEqual({ code: 'human_request', label: 'The customer asked for a person', total: 2 })
    expect(escalations.reasons.map((reason) => [reason.code, reason.total]).sort()).toEqual([
      ['human_request', 2], ['keyword_rule', 1], ['low_confidence', 1], ['staff', 1], ['unknown', 1],
    ])
    expect(rules.keywordsMatched).toEqual([{ keyword: 'refund', total: 1 }])
  })

  it('counts the business rules that replies followed, and what a deleted rule shows', async () => {
    const staff = await createBusinessWithStaff('stats')
    const conversationId = await addConversation(staff, { createdAt: '2027-03-02T10:00:00Z' })
    const inserted = await pool.query(
      `INSERT INTO business_rules (business_id, title, description) VALUES ($1, 'Returns in 30 days', 'x'), ($1, 'Shipping', 'y') RETURNING id, title`,
      [staff.businessId],
    )
    const returns = inserted.rows.find((row) => row.title === 'Returns in 30 days').id
    const shipping = inserted.rows.find((row) => row.title === 'Shipping').id
    const when = '2027-03-03T10:00:00Z'
    await addEvent(staff, conversationId, { type: 'rule_used', details: { ruleIds: [returns, shipping] }, createdAt: when })
    await addEvent(staff, conversationId, { type: 'rule_used', details: { ruleIds: [returns] }, createdAt: when })
    await pool.query('DELETE FROM business_rules WHERE id = $1', [shipping])
    const { followed } = (await read(staff.owner)).body.rules
    expect(followed).toEqual([
      { ruleId: returns, title: 'Returns in 30 days', total: 2 },
      { ruleId: shipping, title: null, total: 1 },
    ])
  })

  it('counts review bypasses and ratings', async () => {
    const staff = await createBusinessWithStaff('stats')
    const conversationId = await addConversation(staff, { createdAt: '2027-03-02T10:00:00Z' })
    const when = '2027-03-03T10:00:00Z'
    await addEvent(staff, conversationId, { type: 'review_bypassed', actor: 'agent', createdAt: when })
    for (const score of [5, 4, 4]) {
      await addEvent(staff, conversationId, { type: 'csat_rated', actor: 'customer', details: { score }, createdAt: when })
    }
    await addEvent(staff, conversationId, { type: 'csat_rated', actor: 'customer', details: { score: 1 }, createdAt: '2027-04-01T00:00:00Z' })
    const body = (await read(staff.owner)).body
    expect(body.reviewBypasses).toBe(1)
    expect(body.csat).toEqual({
      ratings: 3,
      average: 4.33,
      scores: [{ score: 1, total: 0 }, { score: 2, total: 0 }, { score: 3, total: 0 }, { score: 4, total: 2 }, { score: 5, total: 1 }],
    })
  })

  it('sums AI calls and tokens per day, without a cost in dollars', async () => {
    const staff = await createBusinessWithStaff('stats')
    const insertRun = (status, createdAt, tokens) =>
      pool.query(
        `INSERT INTO ai_runs (business_id, purpose, status, provider, model, prompt_version, input_tokens, output_tokens, error_code, cost_usd, created_at)
         VALUES ($1, 'autopilot_reply', $2, 'p', 'm', 'v1', $3, $4, $5, 0.5, $6)`,
        [staff.businessId, status, tokens, tokens / 2, status === 'failed' ? 'provider_error' : null, createdAt],
      )
    await insertRun('succeeded', '2027-03-02T10:00:00Z', 100)
    await insertRun('succeeded', '2027-03-02T11:00:00Z', 300)
    await insertRun('failed', '2027-03-03T11:00:00Z', 0)
    await insertRun('succeeded', '2027-03-20T11:00:00Z', 900)
    const { aiUsage } = (await read(staff.owner)).body
    expect(aiUsage).toMatchObject({ calls: 3, failedCalls: 1, inputTokens: 400, outputTokens: 200 })
    expect(aiUsage.days.find((day) => day.day === '2027-03-02')).toEqual({ day: '2027-03-02', calls: 2, inputTokens: 400, outputTokens: 200 })
    expect(JSON.stringify(aiUsage)).not.toMatch(/cost/i)
  })

  it('never shows another business', async () => {
    const staff = await createBusinessWithStaff('stats')
    const other = await createBusinessWithStaff('other')
    await addConversation(other, { createdAt: '2027-03-02T10:00:00Z', replies: [['ai', 5]], resolvedAt: '2027-03-02T11:00:00Z' })
    const body = (await read(staff.owner)).body
    expect(body.volume.created).toBe(0)
    expect(body.resolvedBy).toEqual({ aiOnly: 0, withPerson: 0 })
  })
})
