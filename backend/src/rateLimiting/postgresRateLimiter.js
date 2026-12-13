import { createHash } from 'node:crypto'
import { pool as defaultPool } from '../db/databasePool.js'
import { logger as applicationLogger } from '../observability/logger.js'

// Fixed-window counters in Postgres (#145), shared by every API process. Redis can replace it later behind the
// same two functions. Keys are hashed before they are stored (no email or IP in the table).
//
//   consume(key, { limit, windowMilliseconds })  counts one hit; { isAllowed, retryAfterSeconds }
//   check(key, { limit, windowMilliseconds })    reads without counting (for limits on failures only)
//
// When the database cannot answer, the request is allowed: the limiter must not lock everyone out on its own.

const CLEANUP_EVERY_HITS = 500
const KEEP_COUNTERS_FOR = '1 day'

function hashKey(key) {
  return createHash('sha256').update(key).digest('hex')
}

// The start of the current window, computed by Postgres so every process agrees.
const WINDOW_START_SQL = `to_timestamp(floor(extract(epoch FROM now()) * 1000 / $2) * $2 / 1000)`

export function createPostgresRateLimiter({ pool = defaultPool, logger = applicationLogger } = {}) {
  let hitsSinceCleanup = 0

  function toDecision(row, { limit, windowMilliseconds }) {
    const hitCount = Number(row?.hit_count ?? 0)
    const secondsLeft = row ? Math.max(1, Math.ceil(Number(row.seconds_left))) : Math.ceil(windowMilliseconds / 1000)
    return { isAllowed: hitCount <= limit, hitCount, retryAfterSeconds: secondsLeft }
  }

  async function consume(key, rule) {
    try {
      const result = await pool.query(
        `INSERT INTO rate_limit_counters (key_hash, window_start, hit_count)
         VALUES ($1, ${WINDOW_START_SQL}, 1)
         ON CONFLICT (key_hash, window_start) DO UPDATE SET hit_count = rate_limit_counters.hit_count + 1
         RETURNING hit_count,
                   extract(epoch FROM window_start + $2 * interval '1 millisecond' - now()) AS seconds_left`,
        [hashKey(key), rule.windowMilliseconds],
      )
      cleanUpNowAndThen()
      return toDecision(result.rows[0], rule)
    } catch (error) {
      logger.warn('Rate limiter could not count a hit; allowing the request:', error.message)
      return { isAllowed: true, hitCount: 0, retryAfterSeconds: 0 }
    }
  }

  async function check(key, rule) {
    try {
      const result = await pool.query(
        `SELECT hit_count,
                extract(epoch FROM window_start + $2 * interval '1 millisecond' - now()) AS seconds_left
         FROM rate_limit_counters
         WHERE key_hash = $1 AND window_start = ${WINDOW_START_SQL}`,
        [hashKey(key), rule.windowMilliseconds],
      )
      const decision = toDecision(result.rows[0], rule)
      // A failure-only limit blocks once the limit is reached: the next attempt would be one too many.
      return { ...decision, isAllowed: decision.hitCount < rule.limit }
    } catch (error) {
      logger.warn('Rate limiter could not read a counter; allowing the request:', error.message)
      return { isAllowed: true, hitCount: 0, retryAfterSeconds: 0 }
    }
  }

  function cleanUpNowAndThen() {
    hitsSinceCleanup += 1
    if (hitsSinceCleanup < CLEANUP_EVERY_HITS) {
      return
    }
    hitsSinceCleanup = 0
    pool
      .query(`DELETE FROM rate_limit_counters WHERE window_start < now() - interval '${KEEP_COUNTERS_FOR}'`)
      .catch((error) => logger.warn('Rate limiter cleanup failed:', error.message))
  }

  return { consume, check }
}
