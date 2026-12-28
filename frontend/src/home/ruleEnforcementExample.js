import { t } from '../i18n/staffTexts.js'

// The headline example from Plan.md, told by the correction on the home page and the auth pages.
// Static sample data: no real customer, agent or business.
export const SAMPLE_CUSTOMER_MESSAGE = t("Hi, my order still hasn't arrived and I'd like my money back.")

// The agent's draft in pieces. brokenRule marks a phrase the review strikes out, and names the rule it breaks.
export const DRAFT_PIECES = [
  { text: t("Don't worry, we will ") },
  { text: t('definitely refund you tomorrow'), brokenRule: t('Never promise refunds without checking eligibility') },
  { text: t('. Sorry for the inconvenience, your package ') },
  { text: t('should arrive soon'), brokenRule: t('Never guarantee delivery dates') },
  { text: '.' },
]

export const APPROVED_REPLY =
  t("We sincerely apologize for the inconvenience. We would be happy to review your refund request and check its eligibility. Regarding your package, we'll provide you with the latest available delivery information.")
