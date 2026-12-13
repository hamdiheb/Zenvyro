import { pool } from '../db/databasePool.js'
import { environmentConfig } from '../config/environmentConfig.js'
import { effectiveLimits, readBusinessAiUsage } from '../ai/aiBudget.js'
import { sumTokenUsagePerMonth } from '../repositories/aiRunsRepository.js'

const MONTHS_SHOWN = 12

// AI usage of one business (#146): today and this month (UTC) against its limits, and the last 12 months.
// Tokens only: what a token costs depends on the model and the provider's prices, which are not stored here.
export async function getAiUsageForBusiness({ businessId }) {
  const usage = await readBusinessAiUsage(pool, { businessId })
  const limits = effectiveLimits(usage, environmentConfig.aiConfig.budget)
  const months = await sumTokenUsagePerMonth(pool, { businessId })
  return {
    today: { tokens: usage.dayTokens, calls: usage.dayCalls, tokenLimit: limits.dailyTokenLimit },
    month: { tokens: usage.monthTokens, calls: usage.monthCalls, tokenLimit: limits.monthlyTokenLimit },
    callsPerMinuteLimit: limits.callsPerMinute,
    months: months.slice(0, MONTHS_SHOWN).map((month) => ({
      month: month.month,
      calls: month.runCount,
      inputTokens: month.inputTokens,
      outputTokens: month.outputTokens,
    })),
  }
}
