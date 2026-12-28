import { t } from '../i18n/staffTexts.js'

// Sample data for the feature previews on the home page. Static: no real customer, agent or business.
const MINUTE_MILLISECONDS = 60_000
const minutesAgo = (minutes) => new Date(Date.now() - minutes * MINUTE_MILLISECONDS).toISOString()

export const SAMPLE_RULES = [
  { title: t('Never promise refunds without checking eligibility'), severity: 'critical' },
  { title: t('Never guarantee delivery dates'), severity: 'high' },
  { title: t('Never disclose internal information'), severity: 'high' },
  { title: t('Always stay professional and friendly'), severity: 'medium' },
]

export const SAMPLE_ORIGIN = {
  status: 'detected',
  countryCode: 'ES',
  countryName: t('Spain'),
  region: t('Catalonia'),
  flagImageUrl: null,
  languages: [t('Spanish'), t('Catalan')],
  currencies: [{ code: 'EUR', symbol: '€' }],
  detectedAt: minutesAgo(6),
}

const sampleConversation = (id, customerName, countryCode, countryName, changes) => ({
  id,
  customerName,
  channel: 'web_widget',
  mode: 'human',
  status: 'open',
  origin: { countryCode, countryName, flagImageUrl: null },
  ...changes,
})

export const SAMPLE_CONVERSATIONS = [
  sampleConversation('sample-1', t('Customer A'), 'ES', t('Spain'), {
    lastMessage: { preview: t("My order still hasn't arrived."), senderType: 'customer' },
    lastMessageAt: minutesAgo(2),
  }),
  sampleConversation('sample-2', t('Customer B'), 'FR', t('France'), {
    mode: 'ai',
    lastMessage: { preview: t('You can return unworn shoes within 30 days.'), senderType: 'ai' },
    lastMessageAt: minutesAgo(9),
  }),
]

export const SAMPLE_ARTICLES = [
  { title: t('Return policy'), preview: t('Customers can return unworn items within 30 days of delivery.') },
  { title: t('Shipping'), preview: t('Orders leave our warehouse on working days.') },
  { title: t('Opening hours'), preview: t('We answer from Monday to Friday, 9:00 to 18:00.') },
]

const SAMPLE_NAMES = { 'sample-agent': t('An agent') }
export const sampleNameFor = (userId) => SAMPLE_NAMES[userId] || ''

// Oldest first, like the API.
export const SAMPLE_ACTIVITY = [
  { id: 'event-1', type: 'escalated', actorType: 'ai', details: { escalationReason: t('the customer asked for a person') }, createdAt: minutesAgo(12) },
  { id: 'event-2', type: 'mode_changed', actorType: 'agent', actorUserId: 'sample-agent', details: { reason: 'takeover' }, createdAt: minutesAgo(10) },
  { id: 'event-3', type: 'draft_sent', actorType: 'agent', actorUserId: 'sample-agent', details: {}, createdAt: minutesAgo(8) },
]
