import { pool } from '../src/db/databasePool.js'
import { insertAiRun, sumTokenUsagePerMonth } from '../src/repositories/aiRunsRepository.js'
import {
  prepareTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
} from './helpers/databaseTestHelper.js'

async function createBusiness(name) {
  const result = await pool.query(
    `INSERT INTO businesses (name, slug, widget_key) VALUES ($1, $2, $3) RETURNING id`,
    [name, `${name}-ai-runs`, `wk_${name}_ai_runs`],
  )
  return result.rows[0].id
}

async function createConversation(businessId) {
  const customer = await pool.query(
    `INSERT INTO customers (business_id, name) VALUES ($1, 'Buyer') RETURNING id`,
    [businessId],
  )
  const conversation = await pool.query(
    `INSERT INTO conversations (business_id, customer_id, last_message_at) VALUES ($1, $2, now()) RETURNING id`,
    [businessId, customer.rows[0].id],
  )
  return conversation.rows[0].id
}

const baseRun = { purpose: 'autopilot_reply', provider: 'test-provider', model: 'test-model', promptVersion: 'v1' }

describe('ai_runs', () => {
  beforeAll(prepareTestDatabase)
  beforeEach(clearTestDatabase)
  afterAll(async () => {
    await clearTestDatabase()
    await closeTestDatabase()
  })

  test('replaces the unused ai_events table', async () => {
    const result = await pool.query(`SELECT to_regclass('public.ai_events') AS table_name`)
    expect(result.rows[0].table_name).toBeNull()
  })

  test('stores a succeeded and a failed run', async () => {
    const businessId = await createBusiness('alpha')
    const conversationId = await createConversation(businessId)
    await insertAiRun(pool, { ...baseRun, businessId, conversationId, status: 'succeeded', inputTokens: 10, outputTokens: 5, modelTier: 'premium', costInUsd: 0.00012345 })
    await insertAiRun(pool, { ...baseRun, businessId, status: 'failed', errorCode: 'provider_timeout', attempts: 3 })

    const rows = (await pool.query(`SELECT status, error_code, attempts, model_tier, cost_usd FROM ai_runs ORDER BY created_at, status DESC`)).rows
    expect(rows).toHaveLength(2)
    expect(rows.find((row) => row.status === 'failed')).toEqual({ status: 'failed', error_code: 'provider_timeout', attempts: 3, model_tier: null, cost_usd: null })
    expect(rows.find((row) => row.status === 'succeeded')).toMatchObject({ model_tier: 'premium', cost_usd: '0.00012345' })
  })

  test('refuses a failed run without an error code and a succeeded run with one', async () => {
    const businessId = await createBusiness('alpha')
    await expect(insertAiRun(pool, { ...baseRun, businessId, status: 'failed' })).rejects.toMatchObject({ code: '23514' })
    await expect(
      insertAiRun(pool, { ...baseRun, businessId, status: 'succeeded', errorCode: 'oops' }),
    ).rejects.toMatchObject({ code: '23514' })
  })

  test('refuses an unknown purpose', async () => {
    const businessId = await createBusiness('alpha')
    await expect(
      insertAiRun(pool, { ...baseRun, businessId, purpose: 'other', status: 'succeeded' }),
    ).rejects.toMatchObject({ code: '23514' })
  })

  test('refuses a conversation of another business', async () => {
    const alphaId = await createBusiness('alpha')
    const betaId = await createBusiness('beta')
    const betaConversationId = await createConversation(betaId)
    await expect(
      insertAiRun(pool, { ...baseRun, businessId: alphaId, conversationId: betaConversationId, status: 'succeeded' }),
    ).rejects.toMatchObject({ code: '23503' })
  })

  test('sums token usage per month for one business only', async () => {
    const alphaId = await createBusiness('alpha')
    const betaId = await createBusiness('beta')
    await insertAiRun(pool, { ...baseRun, businessId: alphaId, status: 'succeeded', inputTokens: 100, outputTokens: 20 })
    await insertAiRun(pool, { ...baseRun, businessId: alphaId, status: 'succeeded', inputTokens: 50, outputTokens: 10 })
    await insertAiRun(pool, { ...baseRun, businessId: alphaId, status: 'failed', errorCode: 'x' })
    await insertAiRun(pool, { ...baseRun, businessId: betaId, status: 'succeeded', inputTokens: 999, outputTokens: 999 })
    await pool.query(
      `UPDATE ai_runs SET created_at = '2026-01-15T10:00:00Z' WHERE business_id = $1 AND input_tokens = 50`,
      [alphaId],
    )

    const usage = await sumTokenUsagePerMonth(pool, { businessId: alphaId })
    const currentMonth = new Date().toISOString().slice(0, 7)
    expect(usage).toEqual([
      { month: currentMonth, runCount: 2, inputTokens: 100, outputTokens: 20 },
      { month: '2026-01', runCount: 1, inputTokens: 50, outputTokens: 10 },
    ])
  })
})
