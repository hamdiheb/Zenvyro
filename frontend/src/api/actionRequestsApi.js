import { buildQueryString, requestJson } from './apiClient.js'

const ACTION_REQUESTS_BASE_PATH = '/api/action-requests'

// Requests for something only a person may do, such as a refund (#236), newest first:
// { actionRequests: [{ id, conversationId, customerName, kind, orderName, details, status, isRequestedByAi, requestedBy,
//   decidedBy, decidedAt, decisionNote, completedBy, completedAt, createdAt }], nextCursor }.
// kind: refund, cancellation or other. status: pending, approved, rejected or completed.
/** @param {{ status?: string, conversationId?: string, cursor?: string | null, limit?: number, signal?: AbortSignal }} [page] */
export function listActionRequests({ status, conversationId, cursor, limit, signal } = {}) {
  return requestJson(`${ACTION_REQUESTS_BASE_PATH}${buildQueryString({ status, conversationId, cursor, limit })}`, { signal })
}

// All staff. Returns { actionRequest }, like the three steps below.
export function createActionRequest(conversationId, { kind, details, orderName }) {
  return requestJson(`/api/conversations/${conversationId}/action-requests`, { method: 'POST', body: { kind, details, orderName } })
}

// Owners and admins only (403 for agents). decision: approve or reject. 409 when someone else already decided.
export function decideActionRequest(actionRequestId, decision, note = '') {
  return requestJson(`${ACTION_REQUESTS_BASE_PATH}/${actionRequestId}/${decision}`, { method: 'POST', body: { note } })
}

// All staff, once it is approved and carried out in the shop.
export function completeActionRequest(actionRequestId) {
  return requestJson(`${ACTION_REQUESTS_BASE_PATH}/${actionRequestId}/complete`, { method: 'POST' })
}
