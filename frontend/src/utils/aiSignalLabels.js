// What the AI read in the customer's messages (#212), in words for staff. An unknown value is shown as it is.
const CATEGORY_LABELS = {
  greeting: 'Greeting',
  business_question: 'Question about the business',
  account_or_order: 'Account or order',
  refund_or_cancellation: 'Refund or cancellation',
  complaint: 'Complaint',
  human_request: 'Asked for a person',
  other: 'Something else',
}
const SENTIMENT_LABELS = { positive: 'Positive', neutral: 'Neutral', negative: 'Negative' }

export const labelForCategory = (category) => CATEGORY_LABELS[category] ?? category
export const labelForSentiment = (sentiment) => SENTIMENT_LABELS[sentiment] ?? sentiment
