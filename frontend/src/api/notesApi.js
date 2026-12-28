import { requestJson, buildQueryString } from './apiClient.js'

// Internal notes (#221): staff only, the customer and the AI never get them.
function buildNotesPath(conversationId) {
  return `/api/conversations/${conversationId}/notes`
}

// One page: { notes, nextCursor }. The newest page comes first; the notes in it are oldest first.
/**
 * @param {string} conversationId
 * @param {{ cursor?: string | null, limit?: number, signal?: AbortSignal }} [page]
 */
export function listInternalNotes(conversationId, { cursor, limit, signal } = {}) {
  return requestJson(`${buildNotesPath(conversationId)}${buildQueryString({ cursor, limit })}`, { signal })
}

export function createInternalNote(conversationId, body) {
  return requestJson(buildNotesPath(conversationId), { method: 'POST', body: { body } })
}
