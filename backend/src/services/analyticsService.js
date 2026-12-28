import { pool } from '../db/databasePool.js'
import {
  countReviewBypasses,
  findDailyAiUsage,
  findDailyVolume,
  findEscalationCounts,
  findKeywordRuleHits,
  findRatingCounts,
  findResolvedByCounts,
  findResponseTimes,
  findRuleUseCounts,
} from '../repositories/analyticsRepository.js'

const DAY_MILLISECONDS = 24 * 60 * 60 * 1000

// Plain-language names for the autopilot's hand-over codes (escalationPolicy.js). A code this list does not know
// is shown as it is, so a new code never disappears from the chart.
const ESCALATION_LABELS = {
  human_request: 'The customer asked for a person',
  keyword_rule: 'A keyword rule matched',
  business_question: 'No rule or article covered the question',
  account_or_order: 'Account or order question, not covered',
  refund_or_cancellation: 'Refund or cancellation, not covered',
  complaint: 'Complaint, not covered',
  needs_human: 'The AI asked for a person',
  low_confidence: 'The AI was not sure',
  review_failed: 'The reply broke a business rule',
  review_unavailable: 'The reply could not be checked',
  repeated_message: 'The customer repeated the message',
  unanswered: 'The customer waited too long',
  too_slow: 'The AI took too long',
  quota_exceeded: 'AI usage limit reached',
  ai_unavailable: 'The AI provider was unavailable',
  ai_failed: 'An internal error stopped the AI',
  not_configured: 'No AI configuration yet',
  staff: 'A team member escalated it',
  unknown: 'Before reasons were recorded',
}

const toNumberOrNull = (value) => (value === null || value === undefined ? null : Math.round(Number(value)))
const dayText = (value) => String(value)

// from and until are UTC midnights, until exclusive. The counts are exact for that range.
export async function getAnalytics({ businessId, from, until }) {
  const dayCount = Math.round((until.getTime() - from.getTime()) / DAY_MILLISECONDS)
  const range = { businessId, from: from.toISOString(), until: until.toISOString() }
  const [volume, times, resolvedBy, escalations, keywordHits, ruleUse, bypasses, ratings, usage] = await Promise.all([
    findDailyVolume(pool, { ...range, dayCount }),
    findResponseTimes(pool, range),
    findResolvedByCounts(pool, range),
    findEscalationCounts(pool, range),
    findKeywordRuleHits(pool, range),
    findRuleUseCounts(pool, range),
    countReviewBypasses(pool, range),
    findRatingCounts(pool, range),
    findDailyAiUsage(pool, { ...range, dayCount }),
  ])

  const ratingTotal = ratings.reduce((sum, row) => sum + row.total, 0)
  const ratingSum = ratings.reduce((sum, row) => sum + row.score * row.total, 0)
  return {
    range: { firstDay: from.toISOString().slice(0, 10), lastDay: new Date(until.getTime() - DAY_MILLISECONDS).toISOString().slice(0, 10) },
    volume: {
      created: volume.reduce((sum, row) => sum + row.created, 0),
      resolved: volume.reduce((sum, row) => sum + row.resolved, 0),
      days: volume.map((row) => ({ day: dayText(row.day), created: row.created, resolved: row.resolved })),
    },
    firstReplySeconds: { measured: times.first_reply_count, median: toNumberOrNull(times.first_reply_median), p90: toNumberOrNull(times.first_reply_p90) },
    resolutionSeconds: { measured: times.resolution_count, median: toNumberOrNull(times.resolution_median), p90: toNumberOrNull(times.resolution_p90) },
    resolvedBy: { aiOnly: resolvedBy.ai_only, withPerson: resolvedBy.with_person },
    escalations: {
      total: escalations.reduce((sum, row) => sum + row.total, 0),
      reasons: escalations.map((row) => ({ code: row.code, label: ESCALATION_LABELS[row.code] ?? row.code, total: row.total })),
    },
    rules: {
      followed: ruleUse.map((row) => ({ ruleId: row.rule_id, title: row.title, total: row.total })),
      keywordsMatched: keywordHits.map((row) => ({ keyword: row.keyword, total: row.total })),
    },
    reviewBypasses: bypasses,
    csat: {
      ratings: ratingTotal,
      average: ratingTotal === 0 ? null : Math.round((ratingSum / ratingTotal) * 100) / 100,
      scores: [1, 2, 3, 4, 5].map((score) => ({ score, total: ratings.find((row) => row.score === score)?.total ?? 0 })),
    },
    aiUsage: {
      calls: usage.reduce((sum, row) => sum + row.calls, 0),
      failedCalls: usage.reduce((sum, row) => sum + row.failed, 0),
      inputTokens: usage.reduce((sum, row) => sum + Number(row.input_tokens), 0),
      outputTokens: usage.reduce((sum, row) => sum + Number(row.output_tokens), 0),
      days: usage.map((row) => ({
        day: dayText(row.day), calls: row.calls, inputTokens: Number(row.input_tokens), outputTokens: Number(row.output_tokens),
      })),
    },
  }
}
