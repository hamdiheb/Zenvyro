import { buildQueryString, requestJson } from './apiClient.js'

// Data subject requests (#203). Customer export and deletion: owners and admins. Workspace deletion: the owner.

// Everything stored about one customer, as one JSON document. The export is recorded in the audit log.
export function exportCustomerData(customerId) {
  return requestJson(`/api/customers/${encodeURIComponent(customerId)}/export`, { method: 'POST' })
}

// Deletes the customer and all their conversations at once. customerName must match the customer's name.
// Returns { conversationCount, messageCount }.
export function deleteCustomer(customerId, customerName) {
  return requestJson(`/api/customers/${encodeURIComponent(customerId)}`, { method: 'DELETE', body: { customerName } })
}

// Closes the customer's chat until they are unblocked (#166). Returns { customer: { id, isBlocked } }.
export function setCustomerBlocked(customerId, isBlocked) {
  return requestJson(`/api/customers/${encodeURIComponent(customerId)}/block`, { method: isBlocked ? 'PUT' : 'DELETE' })
}

// { entries: [{ id, action, actorUserId, actorName, customerId, details, createdAt }] }, newest first (100 at most).
export function listDataRequests() {
  return requestJson('/api/data-requests')
}

// { deletion: { deletionRequestedAt, deletionDueAt } }; both null when no deletion is scheduled.
export function getWorkspaceDeletion() {
  return requestJson('/api/business/deletion')
}

// Owner only. 403 when the workspace name or the password is wrong. Returns { deletion }.
export function scheduleWorkspaceDeletion({ businessName, password }) {
  return requestJson('/api/business/deletion', { method: 'POST', body: { businessName, password } })
}

// Owner only. Returns { deletion } with both dates null.
export function cancelWorkspaceDeletion() {
  return requestJson('/api/business/deletion', { method: 'DELETE' })
}

// How long resolved conversations are kept (#210): { retention: { conversationRetentionMonths } }.
export function getConversationRetention() {
  return requestJson('/api/business/retention')
}

// How many conversations a keeping time would delete: { conversationCount }.
export function previewConversationRetention(months) {
  return requestJson(`/api/business/retention/preview${buildQueryString({ months })}`)
}

// Owner only. Returns { retention }.
export function setConversationRetention(months) {
  return requestJson('/api/business/retention', { method: 'PUT', body: { conversationRetentionMonths: months } })
}
