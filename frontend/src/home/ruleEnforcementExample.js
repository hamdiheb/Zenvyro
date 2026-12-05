// The headline example from Plan.md, used by the hero preview and the rule enforcement showcase.
// Static sample data: no real customer, agent or business.
export const SAMPLE_CUSTOMER_MESSAGE = "Hi, my order still hasn't arrived and I'd like my money back."

export const RISKY_AGENT_DRAFT =
  "Don't worry, we will definitely refund you tomorrow. Sorry for the inconvenience, your package should arrive soon."

// The phrases the review flags, underlined in the showcase.
export const RISKY_PHRASES = ['definitely refund you tomorrow', 'should arrive soon']

export const SUGGESTED_REPLY =
  "We sincerely apologize for the inconvenience. We would be happy to review your refund request and check its eligibility. Regarding your package, we'll provide you with the latest available delivery information."

export const EXAMPLE_VERDICTS = { grammar: 'passed', policy: 'failed', tone: 'needs_improvement' }

export const EXAMPLE_RULES = [
  'Never promise refunds without checking eligibility',
  'Never guarantee delivery dates',
  'Always stay professional and friendly',
  'Never disclose internal information',
  'Follow the official refund policy',
]

// The two rules the example draft breaks, highlighted in the showcase once the review has run.
export const BROKEN_RULE_INDEXES = [0, 1]

// Fixed timestamps keep the preview stable; only the time of day is shown.
export const SAMPLE_CUSTOMER_MESSAGE_RECORD = {
  id: 'sample-customer-message',
  senderType: 'customer',
  body: SAMPLE_CUSTOMER_MESSAGE,
  createdAt: '2027-03-15T14:02:00',
}
