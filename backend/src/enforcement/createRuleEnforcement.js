import { AiProviderError } from '../ai/aiProviderError.js'
import { loadPromptTemplate, RULE_REVIEW_PROMPT_VERSION } from './promptTemplates.js'
import { ruleReviewJsonSchema, REVIEW_PURPOSES } from './verdictSchema.js'
import {
  buildContactAllowlist,
  checkGrounding,
  DEFAULT_FORBIDDEN_PHRASES,
  runDeterministicChecks,
  TEXT_MAXIMUM_LENGTH,
} from './deterministicChecks.js'

// Rule enforcement: one function, reviewText, that checks a text against a business's rules and returns a
// structured verdict. It is shared by every caller (an agent's draft today, AI replies later) and knows nothing
// about drafts, conversations' modes or autopilot. The caller decides what to do with the verdict.
//
//   reviewText({ businessId, configVersionId, text, purpose: 'agent_draft' | 'ai_reply', conversationContext })
//     -> { grammar_status, policy_status, tone_status, issues, suggestion, changes, is_meaning_preserved,
//          is_blocking, review_coverage, config_version_id, prompt_version, ai_run_id }
//
// conversationContext (all optional): { conversationId, messages: [{ role, content }], retrievedArticleIds,
//   citedArticleIds, allowedContactTexts, quotableTexts }.
//
// Layers, cheapest first: input guards, deterministic checks (length, personal data, contact details, forbidden
// phrases), grounding (cited article ids must have been retrieved), then one AI review of the business's rules.
// The first layers never need the AI provider. When it is down, review_coverage is 'deterministic_only' and the
// statuses the AI would have set are null: the caller must not read that as "compliant".

const PURPOSE_TO_AI_RUN_PURPOSE = { agent_draft: 'draft_review', ai_reply: 'reply_review' }
const BLOCKING_SEVERITIES = new Set(['high', 'critical'])
const CONVERSATION_MESSAGES_SENT_TO_REVIEW = 6
const CONVERSATION_MESSAGE_MAXIMUM_LENGTH = 1000

export function createRuleEnforcement({
  completeJson,
  getConfigVersion,
  getActiveConfig,
  forbiddenPhrases = DEFAULT_FORBIDDEN_PHRASES,
  promptVersion = RULE_REVIEW_PROMPT_VERSION,
}) {
  const systemPrompt = loadPromptTemplate(promptVersion)

  // signal (optional): aborts the AI review call (#176); the verdict then falls back to deterministic_only.
  async function reviewText({ businessId, configVersionId = null, text, purpose, conversationContext = {}, signal }) {
    guardInput({ businessId, text, purpose })

    const configVersion = configVersionId
      ? await getConfigVersion({ businessId, configVersionId })
      : await getActiveConfig({ businessId })
    if (!configVersion) {
      throw new Error('No configuration version found for this business.')
    }
    const { settings, rules } = configVersion.snapshot
    const enabledRules = rules.filter((rule) => rule.isEnabled)

    const businessAllowlist = buildContactAllowlist([
      settings.brandVoiceGuidelines,
      settings.aiInstructions,
      ...enabledRules.map((rule) => `${rule.title} ${rule.description}`),
      ...(conversationContext.allowedContactTexts ?? []),
    ])
    // A reply may repeat the email or phone number the customer gave ("we will call you on ..."), but never a link they
    // wrote: anyone can type any link in the chat (#165).
    const allowlist = addCustomerContacts(buildContactAllowlist(customerMessagesOf(conversationContext)), businessAllowlist)

    // Only for AI replies: a staff member decides for themselves what to tell a customer (#155).
    // Rules may be quoted: they are a source of answers.
    const leakGuard = purpose === 'ai_reply'
      ? {
          internalTexts: [settings.aiInstructions, settings.brandVoiceGuidelines],
          quotableTexts: [
            ...enabledRules.flatMap((rule) => [rule.title, rule.description]),
            ...(conversationContext.quotableTexts ?? []),
            ...customerMessagesOf(conversationContext),
          ],
        }
      : undefined

    const deterministicIssues = runDeterministicChecks({ text, allowlist, forbiddenPhrases, leakGuard })
    const groundingIssues = checkGrounding({
      citedArticleIds: conversationContext.citedArticleIds ?? [],
      retrievedArticleIds: conversationContext.retrievedArticleIds ?? [],
    })
    const certainIssues = [...deterministicIssues, ...groundingIssues]

    const isReviewable = text.trim().length > 0 && text.length <= TEXT_MAXIMUM_LENGTH
    const aiReview = isReviewable
      ? await tryAiReview({ businessId, configVersion, settings, enabledRules, text, purpose, conversationContext, signal })
      : null

    return buildVerdict({
      text,
      certainIssues,
      aiReview,
      enabledRules,
      suggestionAllowlist: buildSuggestionAllowlist({ text, allowlist, businessAllowlist }),
      forbiddenPhrases,
      leakGuard,
      configVersionId: configVersion.id,
      promptVersion,
    })
  }

  async function tryAiReview({ businessId, configVersion, settings, enabledRules, text, purpose, conversationContext, signal }) {
    const userContent = JSON.stringify({
      purpose,
      brandVoiceGuidelines: settings.brandVoiceGuidelines,
      aiInstructions: settings.aiInstructions,
      rules: enabledRules.map(({ id, title, description, severity }) => ({ id, title, description, severity })),
      conversation: (conversationContext.messages ?? [])
        .slice(-CONVERSATION_MESSAGES_SENT_TO_REVIEW)
        .map(({ role, content }) => ({ role, content: String(content ?? '').slice(0, CONVERSATION_MESSAGE_MAXIMUM_LENGTH) })),
      text,
    })
    try {
      const { parsedOutput, modelName, aiRunId } = await completeJson({
        purpose: PURPOSE_TO_AI_RUN_PURPOSE[purpose],
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent },
        ],
        jsonSchema: ruleReviewJsonSchema,
        task: 'review',
        modelTier: settings.modelTier,
        signal,
        audit: {
          businessId,
          conversationId: conversationContext.conversationId ?? null,
          promptVersion,
          configVersionId: configVersion.id,
          retrievedArticleIds: conversationContext.retrievedArticleIds ?? [],
        },
      })
      return { ...parsedOutput, modelName, aiRunId: aiRunId ?? null }
    } catch (error) {
      // A provider failure (timeout, circuit open, bad output) leaves the certain checks as the whole verdict.
      // Anything else is a programming error and must not be hidden.
      if (error instanceof AiProviderError) return null
      throw error
    }
  }

  return { reviewText, promptVersion }
}

function guardInput({ businessId, text, purpose }) {
  if (typeof businessId !== 'string' || businessId.length === 0) throw new TypeError('reviewText needs a businessId')
  if (typeof text !== 'string') throw new TypeError('reviewText needs a text string')
  if (!REVIEW_PURPOSES.includes(purpose)) throw new TypeError(`reviewText purpose must be one of ${REVIEW_PURPOSES.join(', ')}`)
}

function customerMessagesOf(conversationContext) {
  return (conversationContext.messages ?? [])
    .filter((message) => message.role === 'customer' || message.role === 'user')
    .map((message) => String(message.content ?? ''))
}

// The customer's emails and phone numbers plus everything the business approved, links included.
function addCustomerContacts(customerContacts, businessAllowlist) {
  return {
    emails: new Set([...businessAllowlist.emails, ...customerContacts.emails]),
    phones: new Set([...businessAllowlist.phones, ...customerContacts.phones]),
    urls: businessAllowlist.urls,
  }
}

// The AI reviewer reads the customer's messages, so it could be talked into adding a contact detail from them. Its
// suggestion may only use what the business approved, or what the reviewed text already said and was allowed to say (#165).
function buildSuggestionAllowlist({ text, allowlist, businessAllowlist }) {
  const textContacts = buildContactAllowlist([text])
  const keepAllowed = (kind) => new Set([...businessAllowlist[kind], ...[...textContacts[kind]].filter((contact) => allowlist[kind].has(contact))])
  return { emails: keepAllowed('emails'), phones: keepAllowed('phones'), urls: businessAllowlist.urls }
}

function buildVerdict({ text, certainIssues, aiReview, enabledRules, suggestionAllowlist, forbiddenPhrases, leakGuard, configVersionId, promptVersion }) {
  const rulesById = new Map(enabledRules.map((rule) => [rule.id, rule]))
  const aiIssues = (aiReview?.issues ?? []).map((issue) => {
    const rule = rulesById.get(issue.ruleId)
    // An id the model made up is dropped; a real rule decides its own severity, not the model.
    return { ...issue, ruleId: rule ? rule.id : null, severity: rule ? rule.severity : issue.severity, layer: 'llm', code: rule ? 'rule_violation' : 'ai_observation' }
  })
  const issues = [...certainIssues, ...aiIssues]
  const hasBlockingIssue = issues.some((issue) => BLOCKING_SEVERITIES.has(issue.severity))

  const reviewCoverage = aiReview ? 'full' : 'deterministic_only'
  let policyStatus = aiReview ? aiReview.policy_status : (certainIssues.length > 0 ? 'failed' : null)
  if (hasBlockingIssue) policyStatus = 'failed'
  else if (policyStatus === 'passed' && issues.length > 0) policyStatus = 'needs_improvement'

  const grammarStatus = aiReview?.grammar_status ?? null
  const toneStatus = aiReview?.tone_status ?? null
  const isCompliant = aiReview !== null
    && issues.length === 0
    && [grammarStatus, policyStatus, toneStatus].every((status) => status === 'passed')

  let suggestion = null
  let changes = []
  if (isCompliant) {
    // Already compliant: the text goes back unchanged, whatever the model wrote. This is what stops an edit loop.
    suggestion = text
  } else if (aiReview && aiReview.changes.length > 0 && aiReview.suggestion !== text) {
    // A suggestion is only offered if it passes the certain checks itself.
    const suggestionIssues = runDeterministicChecks({ text: aiReview.suggestion, allowlist: suggestionAllowlist, forbiddenPhrases, leakGuard })
    if (suggestionIssues.length === 0) {
      suggestion = aiReview.suggestion
      changes = aiReview.changes
    }
  }

  return {
    grammar_status: grammarStatus,
    policy_status: policyStatus,
    tone_status: toneStatus,
    issues,
    suggestion,
    changes,
    is_meaning_preserved: suggestion === null ? null : (suggestion === text ? true : aiReview.is_meaning_preserved),
    is_blocking: hasBlockingIssue,
    review_coverage: reviewCoverage,
    config_version_id: configVersionId,
    prompt_version: promptVersion,
    // The ai_runs row of the AI review, null when it did not run or its audit row could not be written.
    ai_run_id: aiReview?.aiRunId ?? null,
  }
}
