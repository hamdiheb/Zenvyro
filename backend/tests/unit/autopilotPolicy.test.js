import {
  decideAfterGeneration,
  decideAfterReview,
  decideBeforeGeneration,
  detectRepeatedMessage,
  HOLDING_MESSAGE,
  matchKeywordRule,
} from '../../src/autopilot/escalationPolicy.js'
import { buildKnowledgeSearchQuery } from '../../src/autopilot/knowledgeRetrieval.js'
import { trimConversationHistory } from '../../src/autopilot/buildReplyPrompt.js'

// The pure parts of the autopilot (#44): escalation decisions, the knowledge query and the history budget.

const ARTICLE_ID = 'a1'
const RULE_ID = 'r1'

function output(overrides = {}) {
  return {
    reply: 'Hello!',
    intent: 'greeting',
    needsHuman: false,
    needsHumanReason: '',
    citedArticleIds: [],
    citedRuleIds: [],
    sentiment: 'neutral',
    confidence: 0.9,
    ...overrides,
  }
}

describe('decideAfterGeneration', () => {
  it('lets a greeting through without knowledge', () => {
    expect(decideAfterGeneration({ output: output(), retrievedArticleIds: [], escalationRules: [] })).toBeNull()
  })

  it('needs a retrieved citation for a factual answer', () => {
    const factual = output({ intent: 'business_question', citedArticleIds: [ARTICLE_ID] })
    expect(decideAfterGeneration({ output: factual, retrievedArticleIds: [ARTICLE_ID], escalationRules: [] })).toBeNull()
    expect(decideAfterGeneration({ output: factual, retrievedArticleIds: [], escalationRules: [] }).code).toBe('no_grounding')
  })

  it('uses confidence only as a tie-breaker for grounded factual answers', () => {
    const unsure = output({ intent: 'business_question', citedArticleIds: [ARTICLE_ID], confidence: 0.1 })
    expect(decideAfterGeneration({ output: unsure, retrievedArticleIds: [ARTICLE_ID], escalationRules: [] }).code).toBe('low_confidence')
    expect(decideAfterGeneration({ output: output({ confidence: 0 }), retrievedArticleIds: [], escalationRules: [] })).toBeNull()
  })

  it('applies sentiment rules with their action', () => {
    const rules = [{ condition: 'sentiment', value: 'negative', action: 'switch_to_human' }]
    expect(decideAfterGeneration({ output: output({ sentiment: 'negative' }), retrievedArticleIds: [], escalationRules: rules }))
      .toMatchObject({ code: 'sentiment_rule', action: 'switch_to_human' })
  })

  it('always escalates a customer who asks for a person, even with a rule cited', () => {
    const humanRequest = output({ intent: 'human_request', citedRuleIds: [RULE_ID] })
    expect(decideAfterGeneration({ output: humanRequest, retrievedArticleIds: [], enabledRuleIds: [RULE_ID], escalationRules: [] }))
      .toMatchObject({ code: 'human_request', action: 'escalate_conversation' })
  })

  it('lets a business rule ground a factual answer, without any article', () => {
    const factual = output({ intent: 'business_question', citedRuleIds: [RULE_ID] })
    expect(decideAfterGeneration({ output: factual, retrievedArticleIds: [], enabledRuleIds: [RULE_ID], escalationRules: [] })).toBeNull()
  })

  it('does not count a cited rule that is not enabled', () => {
    const factual = output({ intent: 'business_question', citedRuleIds: ['made-up-rule'] })
    expect(decideAfterGeneration({ output: factual, retrievedArticleIds: [], enabledRuleIds: [RULE_ID], escalationRules: [] }).code)
      .toBe('no_grounding')
  })

  it('answers refunds, orders and complaints that a rule or article covers, and hands over the others', () => {
    for (const intent of ['account_or_order', 'refund_or_cancellation', 'complaint']) {
      const covered = output({ intent, citedRuleIds: [RULE_ID] })
      expect(decideAfterGeneration({ output: covered, retrievedArticleIds: [], enabledRuleIds: [RULE_ID], escalationRules: [] })).toBeNull()
      const uncovered = decideAfterGeneration({ output: output({ intent }), retrievedArticleIds: [], enabledRuleIds: [RULE_ID], escalationRules: [] })
      expect(uncovered).toMatchObject({ code: 'no_grounding', action: 'escalate_conversation' })
      expect(uncovered.reason).toMatch(/no business rule or article/)
    }
  })

  it('still hands over when the model asks for a person', () => {
    const unsure = output({ intent: 'refund_or_cancellation', citedRuleIds: [RULE_ID], needsHuman: true, needsHumanReason: 'Unclear.' })
    expect(decideAfterGeneration({ output: unsure, retrievedArticleIds: [], enabledRuleIds: [RULE_ID], escalationRules: [] }).code).toBe('needs_human')
  })
})

describe('decideBeforeGeneration', () => {
  it('matches keyword rules case-insensitively', () => {
    const rules = [{ condition: 'keyword', value: 'Chargeback', action: 'escalate_conversation' }]
    expect(matchKeywordRule({ customerText: 'I will file a CHARGEBACK', escalationRules: rules }).code).toBe('keyword_rule')
    expect(matchKeywordRule({ customerText: 'Hello', escalationRules: rules })).toBeNull()
  })

  it('escalates a customer who repeats the same question', () => {
    expect(detectRepeatedMessage(['Where is the shop?', 'where is the  shop?'])?.code).toBe('repeated_message')
    expect(detectRepeatedMessage(['hi', 'hi'])).toBeNull()
    expect(decideBeforeGeneration({ customerText: 'Something new', earlierCustomerTexts: ['Where is the shop?'], escalationRules: [] })).toBeNull()
  })
})

describe('decideAfterReview', () => {
  const verdict = (overrides) => ({ is_blocking: false, policy_status: 'passed', review_coverage: 'full', suggestion: 'Hello!', is_meaning_preserved: true, ...overrides })

  it('sends a compliant reply as written', () => {
    expect(decideAfterReview({ verdict: verdict(), reply: 'Hello!' })).toEqual({ send: 'Hello!' })
  })

  it('sends the suggestion of a reply that needs improvement', () => {
    expect(decideAfterReview({ verdict: verdict({ policy_status: 'needs_improvement', suggestion: 'Hello there!' }), reply: 'Hello!' }))
      .toEqual({ send: 'Hello there!' })
  })

  it('escalates blocking, failed, unchecked or meaning-changing results', () => {
    expect(decideAfterReview({ verdict: verdict({ is_blocking: true }), reply: 'Hello!' }).escalate.code).toBe('review_failed')
    expect(decideAfterReview({ verdict: verdict({ policy_status: 'failed' }), reply: 'Hello!' }).escalate.code).toBe('review_failed')
    expect(decideAfterReview({ verdict: verdict({ review_coverage: 'deterministic_only' }), reply: 'Hello!' }).escalate.code).toBe('review_unavailable')
    expect(decideAfterReview({ verdict: verdict({ suggestion: 'Other', is_meaning_preserved: false }), reply: 'Hello!' }).escalate.code).toBe('review_failed')
    expect(decideAfterReview({ verdict: verdict({ suggestion: null }), reply: 'Hello!' }).escalate.code).toBe('review_failed')
  })

  it('sends the reply as written when the reviewer only has style notes and no usable suggestion', () => {
    const styleNote = { ruleId: null, severity: 'low', code: 'ai_observation', layer: 'llm' }
    const noted = { policy_status: 'needs_improvement', issues: [styleNote] }
    expect(decideAfterReview({ verdict: verdict({ ...noted, suggestion: null }), reply: 'Hello!' })).toEqual({ send: 'Hello!' })
    expect(decideAfterReview({ verdict: verdict({ ...noted, suggestion: 'Hi.', is_meaning_preserved: false }), reply: 'Hello!' }))
      .toEqual({ send: 'Hello!' })
  })

  it('still escalates a broken business rule that has no usable suggestion', () => {
    const ruleIssue = { ruleId: 'r1', severity: 'medium', code: 'rule_violation', layer: 'llm' }
    const styleNote = { ruleId: null, severity: 'low', code: 'ai_observation', layer: 'llm' }
    const broken = verdict({ policy_status: 'needs_improvement', issues: [styleNote, ruleIssue], suggestion: null })
    expect(decideAfterReview({ verdict: broken, reply: 'Hello!' }).escalate.code).toBe('review_failed')
  })
})

describe('buildKnowledgeSearchQuery', () => {
  it('joins the meaningful words with "or" and drops filler', () => {
    expect(buildKnowledgeSearchQuery('Hi! Do you ship to Spain, please?')).toBe('you or ship or spain')
    expect(buildKnowledgeSearchQuery('hi')).toBeNull()
  })

  it('keeps search operators out of the query', () => {
    expect(buildKnowledgeSearchQuery('"refund" -policy OR (shipping)')).toBe('refund or policy or shipping')
  })
})

describe('trimConversationHistory', () => {
  it('maps senders to roles and leaves system messages out', () => {
    const rows = [
      { sender_type: 'customer', body: 'Hi' },
      { sender_type: 'system', body: 'note' },
      { sender_type: 'ai', body: 'Hello' },
      { sender_type: 'agent', body: 'I am here too' },
    ]
    expect(trimConversationHistory(rows)).toEqual([
      { role: 'customer', content: 'Hi' },
      { role: 'assistant', content: 'Hello' },
      { role: 'agent', content: 'I am here too' },
    ])
  })

  it('leaves the AI holding message out, but keeps the same words from a person', () => {
    const rows = [
      { sender_type: 'customer', body: 'When will I get my refund?' },
      { sender_type: 'ai', body: HOLDING_MESSAGE },
      { sender_type: 'agent', body: HOLDING_MESSAGE },
      { sender_type: 'customer', body: 'Any news?' },
    ]
    expect(trimConversationHistory(rows)).toEqual([
      { role: 'customer', content: 'When will I get my refund?' },
      { role: 'agent', content: HOLDING_MESSAGE },
      { role: 'customer', content: 'Any news?' },
    ])
  })

  it('keeps the newest messages that fit the character budget', () => {
    const rows = Array.from({ length: 8 }, (_unused, index) => ({ sender_type: 'customer', body: `${index}`.repeat(1500) }))
    const kept = trimConversationHistory(rows)
    expect(kept).toHaveLength(6)
    expect(kept[0].content).toBe('2'.repeat(1000))
    expect(kept.at(-1).content).toBe('7'.repeat(1000))
  })
})
