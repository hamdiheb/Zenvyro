import { requestJson } from './apiClient.js'

const LABELS_BASE_PATH = '/api/labels'

export function listLabels() {
  return requestJson(LABELS_BASE_PATH)
}

export function createLabel({ name, colorHex }) {
  return requestJson(LABELS_BASE_PATH, { method: 'POST', body: { name, colorHex } })
}

// Owners and admins only (403 for agents). changes: name, colorHex, or both.
export function updateLabel(labelId, changes) {
  return requestJson(`${LABELS_BASE_PATH}/${labelId}`, { method: 'PATCH', body: changes })
}

// Also takes the label off every conversation. Owners and admins only.
export function deleteLabel(labelId) {
  return requestJson(`${LABELS_BASE_PATH}/${labelId}`, { method: 'DELETE' })
}
