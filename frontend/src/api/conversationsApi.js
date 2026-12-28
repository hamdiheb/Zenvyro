import { requestJson, buildQueryString } from './apiClient.js'

const CONVERSATIONS_BASE_PATH = '/api/conversations'

// filters: view, status, search, labelId, assignedAgentId, activeFrom, activeTo, cursor and limit, each optional (#223).
export function listConversations({ signal, ...filters }) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}${buildQueryString(filters)}`, { signal })
}

// { counts: { open, pending, resolved, escalated }, rating: { averageScore, ratingCount, days } } for the whole business.
export function countConversations() {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/counts`)
}

// { unreadCounts: { [conversationId]: number } }: customer messages the signed-in person has not seen (#224).
export function getUnreadCounts() {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/unread`)
}

export function markConversationRead(conversationId, lastReadSequence) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}/read`, { method: 'PUT', body: { lastReadSequence } })
}

// { orders: { state: 'ok' | 'not_connected' | 'not_verified' | 'unavailable', orders: [...] } } (#218).
export function getConversationOrders(conversationId, { signal } = {}) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}/orders`, { signal })
}

export function getConversation(conversationId) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}`)
}

// changes holds any of: status, assignedAgentId (null unassigns), escalationReason (only with status
// escalated). Never send mode: the server refuses it. Use takeOverConversation and handConversationToAi.
export function updateConversation(conversationId, changes) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}`, { method: 'PATCH', body: changes })
}

export function listConversationMessages(conversationId, { cursor, limit, signal } = {}) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}/messages${buildQueryString({ cursor, limit })}`, {
    signal,
  })
}

// The messages after a sequence number, oldest first: { messages, nextAfterSequence } (#193).
export function listMessagesAfterSequence(conversationId, afterSequence) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}/messages${buildQueryString({ afterSequence })}`)
}

// Staff replies in Human Copilot go through drafts (draftsApi.js); the server answers 409 to a direct post.

// Replaces the conversation's whole label set.
export function setConversationLabels(conversationId, labelIds) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}/labels`, { method: 'PUT', body: { labelIds } })
}

// Human Copilot: the caller becomes the assignee and writes the replies.
export function takeOverConversation(conversationId) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}/takeover`, { method: 'POST' })
}

// AI Autopilot: open drafts are discarded and an escalated conversation goes back to open.
export function handConversationToAi(conversationId) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}/hand-to-ai`, { method: 'POST' })
}

// One page of the audit trail, oldest first within it, the newest page without a cursor:
// { events: [{ id, type, actorType, actorUserId, details, createdAt }], nextCursor }. nextCursor leads to older events.
export function listConversationEvents(conversationId, { cursor } = {}) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}/events${buildQueryString({ cursor })}`)
}
