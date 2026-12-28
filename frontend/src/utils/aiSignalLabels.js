import { t } from '../i18n/staffTexts.js'

// What the AI read in the customer's messages (#212), in words for staff. An unknown value is shown as it is.
const CATEGORY_LABELS = {
  greeting: t('Greeting'),
  business_question: t('Question about the business'),
  account_or_order: t('Account or order'),
  refund_or_cancellation: t('Refund or cancellation'),
  complaint: t('Complaint'),
  human_request: t('Asked for a person'),
  other: t('Something else'),
}
const SENTIMENT_LABELS = { positive: t('Positive'), neutral: t('Neutral'), negative: t('Negative') }

export const labelForCategory = (category) => CATEGORY_LABELS[category] ?? category
export const labelForSentiment = (sentiment) => SENTIMENT_LABELS[sentiment] ?? sentiment
