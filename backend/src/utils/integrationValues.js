// The allowed values of API keys and webhooks (#240), as in migration 055.
export const API_KEY_SCOPES = ['conversations:read', 'customers:read']
export const API_KEY_NAME_MAXIMUM_LENGTH = 60
export const API_KEYS_MAXIMUM_COUNT = 10

export const WEBHOOK_EVENTS = ['conversation.created', 'conversation.escalated', 'conversation.resolved']
// Sent only by the "send a test" button.
export const WEBHOOK_TEST_EVENT = 'ping'
export const WEBHOOK_URL_MAXIMUM_LENGTH = 500
export const WEBHOOKS_MAXIMUM_COUNT = 5
