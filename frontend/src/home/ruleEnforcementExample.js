// The headline example from Plan.md, told by the correction on the home page and the auth pages.
// Static sample data: no real customer, agent or business.
export const SAMPLE_CUSTOMER_MESSAGE = "Hi, my order still hasn't arrived and I'd like my money back."

// The agent's draft in pieces. brokenRule marks a phrase the review strikes out, and names the rule it breaks.
export const DRAFT_PIECES = [
  { text: "Don't worry, we will " },
  { text: 'definitely refund you tomorrow', brokenRule: 'Never promise refunds without checking eligibility' },
  { text: '. Sorry for the inconvenience, your package ' },
  { text: 'should arrive soon', brokenRule: 'Never guarantee delivery dates' },
  { text: '.' },
]

export const APPROVED_REPLY =
  "We sincerely apologize for the inconvenience. We would be happy to review your refund request and check its eligibility. Regarding your package, we'll provide you with the latest available delivery information."
