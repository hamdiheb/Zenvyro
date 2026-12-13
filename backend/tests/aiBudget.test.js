import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { createAiBudget } from '../src/ai/aiBudget.js'
import { insertAiRun } from '../src/repositories/aiRunsRepository.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase } from './helpers/databaseTestHelper.js'

// AI spend limits (#146): budgets read from ai_runs, per business and for the platform, and the usage endpoint.

const LIMITS = Object.freeze({
  businessDailyTokenLimit: 1_000,
  businessMonthlyTokenLimit: 5_000,
  businessCallsPerMinute: 10,
  platformDailyTokenLimit: 1_000_000,
})

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
})

afterAll(async () => {
  await closeTestDatabase()
})

async function recordUsage(businessId, { inputTokens, outputTokens = 0, createdAt = null }) {
  const runId = await insertAiRun(pool, {
    businessId,
    purpose: 'autopilot_reply',
    status: 'succeeded',
    provider: 'mock',
    model: 'mock-reply',
    promptVersion: 'test',
    inputTokens,
    outputTokens,
  })
  if (createdAt) {
    await pool.query('UPDATE ai_runs SET created_at = $2 WHERE id = $1', [runId, createdAt])
  }
}

const checkWith = (limits = LIMITS) => createAiBudget({ limits, cacheMilliseconds: 0 }).checkBudget

describe('checkBudget', () => {
  it('allows a business under its limits', async () => {
    const { businessId } = await createBusinessWithStaff('under')
    await recordUsage(businessId, { inputTokens: 400, outputTokens: 100 })
    expect(await checkWith()({ businessId })).toBeNull()
  })

  it('refuses a business that used its daily tokens, and not another business', async () => {
    const { businessId } = await createBusinessWithStaff('spender')
    const { businessId: otherBusinessId } = await createBusinessWithStaff('saver')
    await recordUsage(businessId, { inputTokens: 900, outputTokens: 100 })
    const checkBudget = checkWith()
    expect(await checkBudget({ businessId })).toMatchObject({ scope: 'business_day' })
    expect(await checkBudget({ businessId: otherBusinessId })).toBeNull()
  })

  it('refuses a business over its monthly tokens even when today is quiet', async () => {
    const { businessId } = await createBusinessWithStaff('monthly')
    // Earlier this month (or today, on the 1st): the monthly limit applies either way; on the 1st the daily one fires.
    const earlierThisMonth = await pool.query(
      `SELECT GREATEST(date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC', now() - interval '1 day') AS at`,
    )
    await recordUsage(businessId, { inputTokens: 5_000, createdAt: earlierThisMonth.rows[0].at })
    expect((await checkWith()({ businessId }))?.scope).toMatch(/^business_(month|day)$/)
  })

  it('uses the business override of the daily limit', async () => {
    const { businessId } = await createBusinessWithStaff('bigger')
    await recordUsage(businessId, { inputTokens: 2_000 })
    expect(await checkWith()({ businessId })).toMatchObject({ scope: 'business_day' })
    await pool.query(
      `UPDATE business_ai_settings SET daily_token_limit = 10000, monthly_token_limit = 100000 WHERE business_id = $1`,
      [businessId],
    )
    expect(await checkWith()({ businessId })).toBeNull()
  })

  it('refuses more calls per minute than allowed, counting calls between readings', async () => {
    const { businessId } = await createBusinessWithStaff('burst')
    const checkBudget = createAiBudget({ limits: { ...LIMITS, businessCallsPerMinute: 3 }, cacheMilliseconds: 60_000 }).checkBudget
    for (let call = 0; call < 3; call += 1) {
      expect(await checkBudget({ businessId })).toBeNull()
    }
    expect(await checkBudget({ businessId })).toMatchObject({ scope: 'business_minute' })
  })

  it('refuses every business once the platform used its daily tokens', async () => {
    const { businessId } = await createBusinessWithStaff('platform')
    await recordUsage(businessId, { inputTokens: 500 })
    const checkBudget = checkWith({ ...LIMITS, platformDailyTokenLimit: 400 })
    expect(await checkBudget({ businessId })).toMatchObject({ scope: 'platform' })
  })

  it('allows the call when usage cannot be read', async () => {
    const brokenPool = { query: async () => { throw new Error('database down') } }
    const checkBudget = createAiBudget({ pool: brokenPool, limits: LIMITS, logger: { warn() {} } }).checkBudget
    expect(await checkBudget({ businessId: '11111111-1111-4111-8111-111111111111' })).toBeNull()
  })
})

describe('GET /api/business-settings/ai-usage', () => {
  it('shows owners and admins their usage against the limits', async () => {
    const { businessId, owner, admin } = await createBusinessWithStaff('usage')
    await recordUsage(businessId, { inputTokens: 300, outputTokens: 50 })

    const response = await request(app).get('/api/business-settings/ai-usage').set('Cookie', owner.cookieHeader)
    expect(response.status).toBe(200)
    expect(response.body.usage).toMatchObject({
      today: { tokens: 350, calls: 1, tokenLimit: expect.any(Number) },
      month: { tokens: 350, calls: 1, tokenLimit: expect.any(Number) },
      callsPerMinuteLimit: expect.any(Number),
      months: [expect.objectContaining({ calls: 1, inputTokens: 300, outputTokens: 50 })],
    })
    expect((await request(app).get('/api/business-settings/ai-usage').set('Cookie', admin.cookieHeader)).status).toBe(200)
  })

  it('is refused to agents and shows only the caller\'s business', async () => {
    const { agent } = await createBusinessWithStaff('agentonly')
    const other = await createBusinessWithStaff('othertenant')
    await recordUsage(other.businessId, { inputTokens: 999 })

    expect((await request(app).get('/api/business-settings/ai-usage').set('Cookie', agent.cookieHeader)).status).toBe(403)
    const ownerResponse = await request(app).get('/api/business-settings/ai-usage').set('Cookie', other.owner.cookieHeader)
    expect(ownerResponse.body.usage.today.tokens).toBe(999)
  })
})
