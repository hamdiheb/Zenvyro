// The JSON the autopilot model must answer with (#44): one generation call gives the reply and the signals the
// escalation policy reads. No separate intent classifier call (C5).

// What the customer wants. The first value is what the mock provider returns, so offline development gets a
// plain greeting reply instead of an escalation.
export const REPLY_INTENTS = [
  'greeting',
  'business_question',
  'account_or_order',
  'refund_or_cancellation',
  'complaint',
  'human_request',
  'other',
]
// Intents that say little about the conversation: "thanks!" must not replace what the customer came for (#212).
export const UNSPECIFIC_INTENTS = ['greeting', 'other']
export const REPLY_SENTIMENTS = ['neutral', 'positive', 'negative']
export const REPLY_MAXIMUM_LENGTH = 1_500

export const autopilotReplyJsonSchema = {
  type: 'object',
  properties: {
    reply: { type: 'string', maxLength: REPLY_MAXIMUM_LENGTH },
    intent: { type: 'string', enum: REPLY_INTENTS },
    needsHuman: { type: 'boolean' },
    needsHumanReason: { type: 'string', maxLength: 300 },
    citedArticleIds: { type: 'array', items: { type: 'string' } },
    // The business rules the reply follows. A rule is a source of facts, like an article.
    citedRuleIds: { type: 'array', items: { type: 'string' } },
    sentiment: { type: 'string', enum: REPLY_SENTIMENTS },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
    // The language of the customer's latest message, as a two-letter code (#219).
    language: { type: 'string', maxLength: 5 },
  },
  required: ['reply', 'intent', 'needsHuman', 'needsHumanReason', 'citedArticleIds', 'citedRuleIds', 'sentiment', 'confidence', 'language'],
  additionalProperties: false,
}
