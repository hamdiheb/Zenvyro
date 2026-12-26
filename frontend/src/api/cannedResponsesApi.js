import { requestJson } from './apiClient.js'

const CANNED_RESPONSES_BASE_PATH = '/api/canned-responses'

// { cannedResponses: [{ id, shortcutText, body, createdAt, updatedAt }] }, sorted by shortcut. The shortcut has no slash.
export function listCannedResponses() {
  return requestJson(CANNED_RESPONSES_BASE_PATH)
}

export function createCannedResponse({ shortcutText, body }) {
  return requestJson(CANNED_RESPONSES_BASE_PATH, { method: 'POST', body: { shortcutText, body } })
}

export function updateCannedResponse(cannedResponseId, { shortcutText, body }) {
  return requestJson(`${CANNED_RESPONSES_BASE_PATH}/${cannedResponseId}`, { method: 'PATCH', body: { shortcutText, body } })
}

export function deleteCannedResponse(cannedResponseId) {
  return requestJson(`${CANNED_RESPONSES_BASE_PATH}/${cannedResponseId}`, { method: 'DELETE' })
}
