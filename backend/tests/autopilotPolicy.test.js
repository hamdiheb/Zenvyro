import {
  decideAfterGeneration,
  decideAfterReview,
  decideBeforeGeneration,
  detectRepeatedMessage,
  matchKeywordRule,
} from '../src/autopilot/escalationPolicy.js'
import { buildKnowledgeSearchQuery } from '../src/autopilot/knowledgeRetrieval.js'
import { trimConversationHistory } from '../src/autopilot/buildReplyPrompt.js'

// The pure parts of the autopilot (#44): escalation decisions, the knowledge query and the history budget.

const ARTICLE_ID = 'a1'

function output(overrides = {}) {
  return {
    reply: 'Hello!',
    intent: 'greeting',
    needsHuman: false,
    needsHumanReason: '',
    citedArticleIds: [],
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

  it('always escalates sensitive intents, whatever the business rules say', () => {
    for (const intent of ['account_or_order', 'refund_or_cancellation', 'complaint', 'human_request']) {
      expect(decideAfterGeneration({ output: output({ intent }), retrievedArticleIds: [], escalationRules: [] }))
        .toMatchObject({ code: intent, action: 'escalate_conversation' })
    }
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

  it('keeps the newest messages that fit the character budget', () => {
    const rows = Array.from({ length: 8 }, (_unused, index) => ({ sender_type: 'customer', body: `${index}`.repeat(1500) }))
    const kept = trimConversationHistory(rows)
    expect(kept).toHaveLength(6)
    expect(kept[0].content).toBe('2'.repeat(1000))
    expect(kept.at(-1).content).toBe('7'.repeat(1000))
  })
})
