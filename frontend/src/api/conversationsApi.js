import { requestJson, buildQueryString } from './apiClient.js'

const CONVERSATIONS_BASE_PATH = '/api/conversations'

export function listConversations({ view, status, cursor, limit }) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}${buildQueryString({ view, status, cursor, limit })}`)
}

export function getConversation(conversationId) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}`)
}

// changes holds any of: status, assignedAgentId (null unassigns), escalationReason (only with status
// escalated). Never send mode: the server refuses it. Use takeOverConversation and handConversationToAi.
export function updateConversation(conversationId, changes) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}`, { method: 'PATCH', body: changes })
}

export function listConversationMessages(conversationId, { cursor, limit } = {}) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}/messages${buildQueryString({ cursor, limit })}`)
}

// clientMessageId is reused on retries, so the server saves the message once (see usePendingClientMessageId).
export function postConversationMessage(conversationId, messageBody, clientMessageId = null) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}/messages`, {
    method: 'POST',
    body: clientMessageId ? { body: messageBody, clientMessageId } : { body: messageBody },
  })
}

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

// The audit trail, oldest first: { events: [{ id, type, actorType, actorUserId, details, createdAt }] }.
export function listConversationEvents(conversationId) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}/events`)
}
