import { z } from 'zod'

// What the rule review model must answer with (src/ai/structuredOutput.js).
export const REVIEW_STATUSES = ['passed', 'failed', 'needs_improvement']
export const ISSUE_SEVERITIES = ['low', 'medium', 'high', 'critical']
export const REVIEW_PURPOSES = ['agent_draft', 'ai_reply']

const reviewStatus = z.enum(REVIEW_STATUSES)

export const ruleReviewSchema = z.strictObject({
  grammar_status: reviewStatus,
  policy_status: reviewStatus,
  tone_status: reviewStatus,
  issues: z.array(
    z.strictObject({ ruleId: z.string().nullable(), severity: z.enum(ISSUE_SEVERITIES), excerpt: z.string(), reason: z.string() }),
  ),
  suggestion: z.string(),
  changes: z.array(z.strictObject({ original: z.string(), replacement: z.string(), reason: z.string() })),
  is_meaning_preserved: z.boolean(),
})
