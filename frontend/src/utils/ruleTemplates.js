// Rules many online shops start with (#241). A template only fills the form: the person changes it to their own policy
// and saves it. So no template states a policy (days, prices) that a business may not have.
export const RULE_TEMPLATES = [
  {
    key: 'delivery',
    title: 'Never guarantee delivery dates',
    description: 'Do not promise an exact delivery date. Give the latest delivery information we have, and say that it is an estimate.',
    severity: 'high',
  },
  {
    key: 'refund',
    title: 'Never promise a refund',
    description: 'Do not say that a refund is approved or on its way. Explain our return policy, and say that a person on our team decides about the refund.',
    severity: 'critical',
  },
  {
    key: 'discount',
    title: 'Do not offer discounts',
    description: 'Do not offer discounts, vouchers or free shipping that are not published on our website.',
    severity: 'high',
  },
  {
    key: 'payment',
    title: 'Never ask for payment details or passwords',
    description: 'Never ask for a card number, a security code or a password. If the customer sends one, ask them not to share it in the chat.',
    severity: 'critical',
  },
  {
    key: 'stock',
    title: 'Do not guess about products or stock',
    description: 'Only state product details and stock that are in our articles or in the order. When it is not known, say so and offer to check with the team.',
    severity: 'medium',
  },
  {
    key: 'advice',
    title: 'No medical or legal advice',
    description: 'Do not give medical, legal or financial advice. Suggest that the customer asks a professional.',
    severity: 'high',
  },
]
