import { requestJson } from './apiClient.js'

// API keys and webhooks (#240). Owners and admins only (403 for agents).
const API_KEYS_PATH = '/api/business/api-keys'
const WEBHOOKS_PATH = '/api/business/webhooks'

// { apiKeys: [{ id, name, keyStart, scopes, createdByName, lastUsedAt, createdAt }] }. Never the key itself.
export function listApiKeys() {
  return requestJson(API_KEYS_PATH)
}

// { apiKey, key }: the only answer that holds the key.
export function createApiKey({ name, scopes }) {
  return requestJson(API_KEYS_PATH, { method: 'POST', body: { name, scopes } })
}

export function deleteApiKey(apiKeyId) {
  return requestJson(`${API_KEYS_PATH}/${apiKeyId}`, { method: 'DELETE' })
}

// { isAvailable, webhooks: [{ id, url, events, isEnabled, failureCount, createdAt }] }.
export function listWebhooks() {
  return requestJson(WEBHOOKS_PATH)
}

// { webhook, secret }: the only answer that holds the signing secret.
export function createWebhook({ url, events }) {
  return requestJson(WEBHOOKS_PATH, { method: 'POST', body: { url, events } })
}

// changes: any of url, events and isEnabled. Returns { webhook }.
export function updateWebhook(webhookId, changes) {
  return requestJson(`${WEBHOOKS_PATH}/${webhookId}`, { method: 'PATCH', body: changes })
}

export function deleteWebhook(webhookId) {
  return requestJson(`${WEBHOOKS_PATH}/${webhookId}`, { method: 'DELETE' })
}

// Sends a "ping" event. The result shows in the deliveries a moment later.
export function sendTestWebhook(webhookId) {
  return requestJson(`${WEBHOOKS_PATH}/${webhookId}/test`, { method: 'POST' })
}

// The latest 20: { deliveries: [{ id, eventType, status, attemptCount, responseStatus, errorCode, lastAttemptAt, createdAt }] }.
export function listWebhookDeliveries(webhookId) {
  return requestJson(`${WEBHOOKS_PATH}/${webhookId}/deliveries`)
}
