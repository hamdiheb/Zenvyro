// When the autopilot hands a conversation to a person (#44). Pure functions over observable signals, so every
// decision can be tested and explained. The model's self-reported confidence is only a tie-breaker (C4).
//
// A decision is null (the AI may answer) or { code, reason, action }:
//   code     a stable snake_case code, for tests and logs
//   reason   one sentence for the team, always platform text and never written by the model (a customer could
//            steer it, #155; the model's own words stay in ai_runs), stored as the conversation's escalation reason (at most 500 characters)
//   keyword  the business's keyword of a keyword rule (#215), otherwise null
//   action   'escalate_conversation' (mode human, status escalated) or 'switch_to_human' (mode human only),
//            from the business's escalation rules. The platform's own reasons always escalate.

export const ESCALATE_ACTION = 'escalate_conversation'
export const SWITCH_TO_HUMAN_ACTION = 'switch_to_human'

// Sent to the customer whenever the AI hands over. Fixed platform text: it never needs a review, and it never
// repeats the content the AI was not allowed to send.
export const HOLDING_MESSAGE =
  "Thanks for your message. I'm passing this to a member of our team, who will reply here as soon as possible."

// The same text in the languages customers write in most (#219), by two-letter code. Any other language gets the
// English text. Fixed platform text: it needs no review, and none of it is written by a model.
const HOLDING_MESSAGES = Object.freeze({
  'en': HOLDING_MESSAGE,
  'es': 'Gracias por tu mensaje. Se lo paso a una persona de nuestro equipo, que te responderá aquí lo antes posible.',
  'ca': 'Gràcies pel teu missatge. Ho passo a una persona del nostre equip, que et respondrà aquí tan aviat com pugui.',
  'fr': "Merci pour votre message. Je le transmets à un membre de notre équipe, qui vous répondra ici dès que possible.",
  'de': 'Danke für Ihre Nachricht. Ich gebe sie an ein Teammitglied weiter, das Ihnen hier so schnell wie möglich antwortet.',
  'it': 'Grazie per il tuo messaggio. Lo passo a un membro del nostro team, che ti risponderà qui il prima possibile.',
  'pt': 'Obrigado pela sua mensagem. Vou passá-la a um membro da nossa equipa, que lhe responderá aqui o mais depressa possível.',
})

// The hand-over text in the customer's language, English when it is not known or not one of the above.
export function holdingMessageFor(language) {
  return HOLDING_MESSAGES[language] ?? HOLDING_MESSAGE
}

// Whether a message body is one of the hand-over texts, in any language.
export function isHoldingMessageText(body) {
  return Object.values(HOLDING_MESSAGES).includes(body)
}

// Intents the AI never handles alone: the customer asked for a person.
const ALWAYS_HUMAN_INTENT_REASONS = {
  human_request: 'The customer asked to talk to a person.',
}
// Intents whose reply states facts about the business, so it must follow a business rule or a retrieved
// knowledge article. The AI answers them when a rule or an article covers them, and hands over otherwise.
const UNGROUNDED_INTENT_REASONS = {
  business_question: "The knowledge base and the business rules do not answer the customer's question.",
  account_or_order: 'The customer asked about their account or an order, and no business rule or article covers it.',
  refund_or_cancellation: 'The customer asked for a refund, a cancellation or an exception, and no business rule or article covers it.',
  complaint: 'The customer made a complaint that no business rule or article covers.',
}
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
  noGrounding: UNGROUNDED_INTENT_REASONS.business_question,
  needsHuman: 'The AI could not answer this itself and asked for a person.',
  lowConfidence: 'The AI was not sure its answer was correct.',
  reviewFailed: 'The AI reply broke a business rule, so it was not sent.',
  reviewUnavailable: 'The AI reply could not be checked against the business rules, so it was not sent.',
  repeatedMessage: 'The customer sent the same message again, so the AI replies were not helping.',
  unanswered: 'The customer waited too long without an AI reply.',
  quotaExceeded: 'The AI usage limit was reached, so a person must reply.',
})

function decision(code, reason, action = ESCALATE_ACTION, keyword = null) {
  return { code, reason: reason.slice(0, REASON_MAXIMUM_LENGTH), action, ...(keyword ? { keyword } : {}) }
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
      return decision('keyword_rule', `Escalation rule: the customer wrote "${rule.value}".`, rule.action, rule.value)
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

// The sources the reply really used: cited articles that were retrieved, and cited rules that are enabled.
// An id the model made up does not count.
export function findGroundedSources({ output, retrievedArticleIds, enabledRuleIds }) {
  const retrievedIds = new Set(retrievedArticleIds)
  const ruleIds = new Set(enabledRuleIds)
  return {
    articleIds: (output.citedArticleIds ?? []).filter((articleId) => retrievedIds.has(articleId)),
    ruleIds: (output.citedRuleIds ?? []).filter((ruleId) => ruleIds.has(ruleId)),
  }
}

// Checks the generation's signals. A factual reply must follow an enabled business rule or a retrieved article.
export function decideAfterGeneration({ output, retrievedArticleIds, enabledRuleIds = [], escalationRules }) {
  if (ALWAYS_HUMAN_INTENT_REASONS[output.intent]) {
    return decision(output.intent, ALWAYS_HUMAN_INTENT_REASONS[output.intent])
  }
  if (output.needsHuman) {
    return decision('needs_human', ESCALATION_REASONS.needsHuman)
  }
  for (const rule of escalationRules ?? []) {
    if (rule.condition === 'sentiment' && rule.value === output.sentiment) {
      return decision('sentiment_rule', `Escalation rule: the customer's message is ${output.sentiment}.`, rule.action)
    }
  }
  if (UNGROUNDED_INTENT_REASONS[output.intent]) {
    const sources = findGroundedSources({ output, retrievedArticleIds, enabledRuleIds })
    if (sources.articleIds.length === 0 && sources.ruleIds.length === 0) {
      return decision('no_grounding', UNGROUNDED_INTENT_REASONS[output.intent])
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
//   only grammar or tone notes, and no     send the reply as written: no business rule is broken, so a style
//   usable suggestion                      note is not a reason to leave the customer waiting for a person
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
  if (hasOnlyStyleNotes(verdict)) {
    return { send: reply }
  }
  return { escalate: decision('review_failed', ESCALATION_REASONS.reviewFailed) }
}

// The reviewer reported issues, but none of them is a broken business rule or a certain check: only grammar or
// tone observations (code 'ai_observation'), and none of them blocking. Blocking issues were handled above.
function hasOnlyStyleNotes(verdict) {
  const issues = verdict.issues ?? []
  return issues.length > 0 && issues.every((issue) => issue.code === 'ai_observation')
}

export function platformEscalation(code, reason) {
  return decision(code, reason)
}
