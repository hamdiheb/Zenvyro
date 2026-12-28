import { z } from 'zod'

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
// What the customer asks to have done (#236). A person decides about it; the AI never does it.
export const REQUESTED_ACTIONS = ['none', 'refund', 'cancellation']
export const REPLY_MAXIMUM_LENGTH = 1_500

export const autopilotReplySchema = z.strictObject({
  reply: z.string().max(REPLY_MAXIMUM_LENGTH),
  intent: z.enum(REPLY_INTENTS),
  needsHuman: z.boolean(),
  needsHumanReason: z.string().max(300),
  citedArticleIds: z.array(z.string()),
  // The business rules the reply follows. A rule is a source of facts, like an article.
  citedRuleIds: z.array(z.string()),
  sentiment: z.enum(REPLY_SENTIMENTS),
  confidence: z.number().min(0).max(1),
  requestedAction: z.enum(REQUESTED_ACTIONS),
  requestedActionOrder: z.string().max(60),
  // The language of the customer's latest message, as a two-letter code (#219).
  language: z.string().max(5),
})

const ORDER_NAME_PATTERN = /^#?[A-Za-z0-9][A-Za-z0-9-]{0,29}$/

// The action the reply asks a person for, as { kind, orderName }, or null. The order number is kept only when it looks like
// one and stands in sourceTexts (what the customer wrote, their orders): the model cannot make one up or slip in a text.
export function readRequestedAction(output, sourceTexts) {
  const kind = output.requestedAction
  if (!REQUESTED_ACTIONS.includes(kind) || kind === 'none') {
    return null
  }
  const orderName = String(output.requestedActionOrder ?? '').trim()
  const isKnownOrder = ORDER_NAME_PATTERN.test(orderName) && sourceTexts.some((text) => text.includes(orderName))
  return { kind, orderName: isKnownOrder ? orderName : null }
}
