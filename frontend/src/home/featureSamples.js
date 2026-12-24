// Sample data for the feature previews on the home page. Static: no real customer, agent or business.
const MINUTE_MILLISECONDS = 60_000
const minutesAgo = (minutes) => new Date(Date.now() - minutes * MINUTE_MILLISECONDS).toISOString()

export const SAMPLE_RULES = [
  { title: 'Never promise refunds without checking eligibility', severity: 'critical' },
  { title: 'Never guarantee delivery dates', severity: 'high' },
  { title: 'Never disclose internal information', severity: 'high' },
  { title: 'Always stay professional and friendly', severity: 'medium' },
]

export const SAMPLE_ORIGIN = {
  status: 'detected',
  countryCode: 'ES',
  countryName: 'Spain',
  region: 'Catalonia',
  flagImageUrl: null,
  languages: ['Spanish', 'Catalan'],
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
  sampleConversation('sample-1', 'Customer A', 'ES', 'Spain', {
    lastMessage: { preview: "My order still hasn't arrived.", senderType: 'customer' },
    lastMessageAt: minutesAgo(2),
  }),
  sampleConversation('sample-2', 'Customer B', 'FR', 'France', {
    mode: 'ai',
    lastMessage: { preview: 'You can return unworn shoes within 30 days.', senderType: 'ai' },
    lastMessageAt: minutesAgo(9),
  }),
]

export const SAMPLE_ARTICLES = [
  { title: 'Return policy', preview: 'Customers can return unworn items within 30 days of delivery.' },
  { title: 'Shipping', preview: 'Orders leave our warehouse on working days.' },
  { title: 'Opening hours', preview: 'We answer from Monday to Friday, 9:00 to 18:00.' },
]

const SAMPLE_NAMES = { 'sample-agent': 'An agent' }
export const sampleNameFor = (userId) => SAMPLE_NAMES[userId] || ''

// Oldest first, like the API.
export const SAMPLE_ACTIVITY = [
  { id: 'event-1', type: 'escalated', actorType: 'ai', details: { escalationReason: 'the customer asked for a person' }, createdAt: minutesAgo(12) },
  { id: 'event-2', type: 'mode_changed', actorType: 'agent', actorUserId: 'sample-agent', details: { reason: 'takeover' }, createdAt: minutesAgo(10) },
  { id: 'event-3', type: 'draft_sent', actorType: 'agent', actorUserId: 'sample-agent', details: {}, createdAt: minutesAgo(8) },
]
