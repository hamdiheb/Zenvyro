// When the autopilot hands a conversation to a person (#44). Pure functions over observable signals, so every
// decision can be tested and explained. The model's self-reported confidence is only a tie-breaker (C4).
//
// A decision is null (the AI may answer) or { code, reason, action }:
//   code     a stable snake_case code, for tests and logs
//   reason   one sentence for the team, stored as the conversation's escalation reason (at most 500 characters)
//   action   'escalate_conversation' (mode human, status escalated) or 'switch_to_human' (mode human only),
//            from the business's escalation rules. The platform's own reasons always escalate.

export const ESCALATE_ACTION = 'escalate_conversation'
export const SWITCH_TO_HUMAN_ACTION = 'switch_to_human'

// Sent to the customer whenever the AI hands over. Fixed platform text: it never needs a review, and it never
// repeats the content the AI was not allowed to send.
export const HOLDING_MESSAGE =
  "Thanks for your message. I'm passing this to a member of our team, who will reply here as soon as possible."

// Intents the AI never handles alone. Q4 (b): no customer specific data. Q9: no refunds or cancellations.
const SENSITIVE_INTENT_REASONS = {
  account_or_order: 'The customer asked about their account or an order. The AI does not use customer data.',
  refund_or_cancellation: 'The customer asked for a refund, a cancellation or an exception. Only a person can decide this.',
  complaint: 'The customer made a complaint.',
  human_request: 'The customer asked to talk to a person.',
}
// Intents that state facts about the business, so the reply must use the knowledge base.
const FACTUAL_INTENTS = new Set(['business_question'])
// Below this, a factual answer is handed over even with citations.
const LOW_CONFIDENCE_THRESHOLD = 0.3
const REASON_MAXIMUM_LENGTH = 500
// A repeated message counts only if it is long enough to be a real question, not "hi" or "ok".
const REPEATED_MESSAGE_MINIMUM_LENGTH = 10

export const ESCALATION_REASONS = Object.freeze({
  notConfigured: 'The business has no AI configuration yet.',
  aiUnavailable: 'The AI could not reply because the AI provider is unavailable.',
  aiFailed: 'The AI could not reply because of an internal error.',
  tooSlow: 'The AI took too long to reply.',
  noGrounding: "The knowledge base does not answer the customer's question.",
  lowConfidence: 'The AI was not sure its answer was correct.',
  reviewFailed: 'The AI reply broke a business rule, so it was not sent.',
  reviewUnavailable: 'The AI reply could not be checked against the business rules, so it was not sent.',
  repeatedMessage: 'The customer sent the same message again, so the AI replies were not helping.',
})

function decision(code, reason, action = ESCALATE_ACTION) {
  return { code, reason: reason.slice(0, REASON_MAXIMUM_LENGTH), action }
}

function normalizeText(text) {
  return String(text ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
}

// The business's keyword rules, matched before any AI call so a match costs nothing.
// escalationRules: [{ condition: 'keyword' | 'sentiment', value, action }] from the config snapshot.
export function matchKeywordRule({ customerText, escalationRules }) {
  const normalizedText = normalizeText(customerText)
  for (const rule of escalationRules ?? []) {
    if (rule.condition !== 'keyword') continue
    const keyword = normalizeText(rule.value)
    if (keyword && normalizedText.includes(keyword)) {
      return decision('keyword_rule', `Escalation rule: the customer wrote "${rule.value}".`, rule.action)
    }
  }
  return null
}

// The customer sends the same question again after an AI reply: the AI is not helping.
// customerTexts: the customer's recent messages, oldest first; the last one is the message being answered.
export function detectRepeatedMessage(customerTexts) {
  const texts = customerTexts.map(normalizeText)
  const latestText = texts.at(-1)
  if (!latestText || latestText.length < REPEATED_MESSAGE_MINIMUM_LENGTH) return null
  return texts.slice(0, -1).includes(latestText)
    ? decision('repeated_message', ESCALATION_REASONS.repeatedMessage)
    : null
}

// Checks before the generation call: business keyword rules, then repetition.
export function decideBeforeGeneration({ customerText, earlierCustomerTexts, escalationRules }) {
  return matchKeywordRule({ customerText, escalationRules }) ?? detectRepeatedMessage([...earlierCustomerTexts, customerText])
}

// Checks the generation's signals. citedArticleIds that were not retrieved do not count as grounding.
export function decideAfterGeneration({ output, retrievedArticleIds, escalationRules }) {
  if (SENSITIVE_INTENT_REASONS[output.intent]) {
    return decision(output.intent, SENSITIVE_INTENT_REASONS[output.intent])
  }
  if (output.needsHuman) {
    const modelReason = String(output.needsHumanReason ?? '').trim()
    return decision('needs_human', modelReason ? `The AI asked for a person: ${modelReason}` : 'The AI asked for a person.')
  }
  for (const rule of escalationRules ?? []) {
    if (rule.condition === 'sentiment' && rule.value === output.sentiment) {
      return decision('sentiment_rule', `Escalation rule: the customer's message is ${output.sentiment}.`, rule.action)
    }
  }
  if (FACTUAL_INTENTS.has(output.intent)) {
    const retrievedIds = new Set(retrievedArticleIds)
    const groundedCitations = (output.citedArticleIds ?? []).filter((articleId) => retrievedIds.has(articleId))
    if (groundedCitations.length === 0) {
      return decision('no_grounding', ESCALATION_REASONS.noGrounding)
    }
    if (output.confidence < LOW_CONFIDENCE_THRESHOLD) {
      return decision('low_confidence', ESCALATION_REASONS.lowConfidence)
    }
  }
  return null
}

// Reads the Rule Enforcement verdict of the reply (#41). Returns { send: body } or { escalate: decision }.
//   blocking issue or failed policy        escalate: the reply is not sent
//   no full AI review (provider down)      escalate: an unchecked reply is not sent
//   compliant (suggestion is the reply)    send the reply
//   needs improvement with a suggestion    send the suggestion (it passed the certain checks itself), unless the
//                                          reviewer says it changes the meaning
//   anything else                          escalate
export function decideAfterReview({ verdict, reply }) {
  if (verdict.is_blocking || verdict.policy_status === 'failed') {
    return { escalate: decision('review_failed', ESCALATION_REASONS.reviewFailed) }
  }
  if (verdict.review_coverage !== 'full') {
    return { escalate: decision('review_unavailable', ESCALATION_REASONS.reviewUnavailable) }
  }
  if (verdict.suggestion === reply) {
    return { send: reply }
  }
  if (typeof verdict.suggestion === 'string' && verdict.suggestion.trim() && verdict.is_meaning_preserved !== false) {
    return { send: verdict.suggestion }
  }
  return { escalate: decision('review_failed', ESCALATION_REASONS.reviewFailed) }
}

export function platformEscalation(code, reason) {
  return decision(code, reason)
}
