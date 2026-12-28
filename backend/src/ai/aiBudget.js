import { pool as defaultPool } from '../db/databasePool.js'
import { logger as applicationLogger } from '../observability/logger.js'
import { runAcrossBusinesses } from '../db/tenantContext.js'

// AI spend limits (#146), checked by completeJson before any provider call. Usage is read from ai_runs, so every
// API and worker process sees the same totals. Days and months are UTC.
//
//   checkBudget({ businessId }) -> null when the call may go ahead, or { scope, message } when it may not.
//
// Scopes, in the order they are checked:
//   platform          all businesses together used AI_PLATFORM_DAILY_TOKEN_LIMIT today
//   business_minute   this business made AI_BUSINESS_CALLS_PER_MINUTE calls in the last minute
//   business_day      this business used its daily token limit (business_ai_settings override, or the default)
//   business_month    this business used its monthly token limit
//
// When usage cannot be read (database error), the call goes ahead: the limits guard spend, they must not take the
// AI down on their own. Readings are cached for a few seconds, so a busy business costs one query per window.

const DEFAULT_CACHE_MILLISECONDS = 5_000
const PLATFORM_CACHE_MILLISECONDS = 30_000

const TOTAL_TOKENS_SQL = `COALESCE(input_tokens, 0) + COALESCE(output_tokens, 0)`
const DAY_START_SQL = `(date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')`
const MONTH_START_SQL = `(date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')`

export async function readBusinessAiUsage(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT
       COALESCE(SUM(${TOTAL_TOKENS_SQL}) FILTER (WHERE created_at >= ${DAY_START_SQL}), 0)::bigint AS day_tokens,
       COUNT(*) FILTER (WHERE created_at >= ${DAY_START_SQL})::int AS day_calls,
       COALESCE(SUM(${TOTAL_TOKENS_SQL}), 0)::bigint AS month_tokens,
       COUNT(*)::int AS month_calls,
       COUNT(*) FILTER (WHERE created_at > now() - interval '1 minute')::int AS minute_calls,
       (SELECT daily_token_limit FROM business_ai_settings WHERE business_id = $1) AS daily_token_limit,
       (SELECT monthly_token_limit FROM business_ai_settings WHERE business_id = $1) AS monthly_token_limit
     FROM ai_runs
     WHERE business_id = $1 AND created_at >= ${MONTH_START_SQL}`,
    [businessId],
  )
  const row = result.rows[0]
  return {
    dayTokens: Number(row.day_tokens),
    dayCalls: row.day_calls,
    monthTokens: Number(row.month_tokens),
    monthCalls: row.month_calls,
    minuteCalls: row.minute_calls,
    dailyTokenLimitOverride: row.daily_token_limit === null ? null : Number(row.daily_token_limit),
    monthlyTokenLimitOverride: row.monthly_token_limit === null ? null : Number(row.monthly_token_limit),
  }
}

async function readPlatformDayTokens(databaseExecutor) {
  const result = await databaseExecutor.query(
    `SELECT COALESCE(SUM(${TOTAL_TOKENS_SQL}), 0)::bigint AS day_tokens FROM ai_runs WHERE created_at >= ${DAY_START_SQL}`,
  )
  return Number(result.rows[0].day_tokens)
}

// The limits that apply to one business: its overrides, else the platform defaults.
export function effectiveLimits(usage, limits) {
  return {
    dailyTokenLimit: usage.dailyTokenLimitOverride ?? limits.businessDailyTokenLimit,
    monthlyTokenLimit: usage.monthlyTokenLimitOverride ?? limits.businessMonthlyTokenLimit,
    callsPerMinute: limits.businessCallsPerMinute,
  }
}

export function createAiBudget({
  pool = defaultPool,
  limits,
  now = Date.now,
  cacheMilliseconds = DEFAULT_CACHE_MILLISECONDS,
  logger = applicationLogger,
}) {
  const businessCache = new Map()
  let platformReading = null

  async function cached(cacheEntry, maximumAgeMilliseconds, read) {
    if (cacheEntry && now() - cacheEntry.readAt < maximumAgeMilliseconds) {
      return cacheEntry
    }
    return { value: await read(), readAt: now() }
  }

  async function checkBudget({ businessId }) {
    try {
      platformReading = await cached(platformReading, PLATFORM_CACHE_MILLISECONDS, () => runAcrossBusinesses(() => readPlatformDayTokens(pool)))
      if (platformReading.value >= limits.platformDailyTokenLimit) {
        return { scope: 'platform', message: 'The platform AI budget for today is used up.' }
      }

      const businessReading = await cached(businessCache.get(businessId), cacheMilliseconds, () => readBusinessAiUsage(pool, { businessId }))
      businessCache.set(businessId, businessReading)
      const usage = businessReading.value
      const businessLimits = effectiveLimits(usage, limits)
      // Counted locally between readings, so a burst inside the cache window is still limited.
      usage.minuteCalls += 1
      if (usage.minuteCalls > businessLimits.callsPerMinute) {
        return { scope: 'business_minute', message: 'This business made too many AI calls in the last minute.' }
      }
      if (usage.dayTokens >= businessLimits.dailyTokenLimit) {
        return { scope: 'business_day', message: 'This business used its AI budget for today.' }
      }
      if (usage.monthTokens >= businessLimits.monthlyTokenLimit) {
        return { scope: 'business_month', message: 'This business used its AI budget for this month.' }
      }
      return null
    } catch (error) {
      logger.warn('Reading AI usage failed; allowing the call:', error.message)
      return null
    }
  }

  return { checkBudget }
}
