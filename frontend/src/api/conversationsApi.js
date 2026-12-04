import { requestJson, buildQueryString } from './apiClient.js'

const CONVERSATIONS_BASE_PATH = '/api/conversations'

export function listConversations({ view, status, cursor, limit }) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}${buildQueryString({ view, status, cursor, limit })}`)
}

export function getConversation(conversationId) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}`)
}

// changes holds any of: status, mode, assignedAgentId (null unassigns).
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
