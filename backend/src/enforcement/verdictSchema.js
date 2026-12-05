// The JSON schema the rule review model must answer with (checked in code by src/ai/jsonSchemaValidation.js).
export const REVIEW_STATUSES = ['passed', 'failed', 'needs_improvement']
export const ISSUE_SEVERITIES = ['low', 'medium', 'high', 'critical']
export const REVIEW_PURPOSES = ['agent_draft', 'ai_reply']

export const ruleReviewJsonSchema = {
  type: 'object',
  properties: {
    grammar_status: { type: 'string', enum: REVIEW_STATUSES },
    policy_status: { type: 'string', enum: REVIEW_STATUSES },
    tone_status: { type: 'string', enum: REVIEW_STATUSES },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          ruleId: { type: ['string', 'null'] },
          severity: { type: 'string', enum: ISSUE_SEVERITIES },
          excerpt: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['ruleId', 'severity', 'excerpt', 'reason'],
        additionalProperties: false,
      },
    },
    suggestion: { type: 'string' },
    changes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          original: { type: 'string' },
          replacement: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['original', 'replacement', 'reason'],
        additionalProperties: false,
      },
    },
    is_meaning_preserved: { type: 'boolean' },
  },
  required: ['grammar_status', 'policy_status', 'tone_status', 'issues', 'suggestion', 'changes', 'is_meaning_preserved'],
  additionalProperties: false,
}
