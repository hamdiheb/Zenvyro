import { requestJson } from './apiClient.js'

const RULES_BASE_PATH = '/api/business-rules'

// A rule is { id, title, description, severity, isEnabled, createdAt, updatedAt }.
// severity: low | medium | high | critical. Every staff role can read; only owners and admins can write.
export function listBusinessRules() {
  return requestJson(RULES_BASE_PATH)
}

// Every write returns the new configuration version: { rule, configVersion: { id, versionNumber } }.
export function createBusinessRule({ title, description, severity, isEnabled }) {
  return requestJson(RULES_BASE_PATH, { method: 'POST', body: { title, description, severity, isEnabled } })
}

// changes holds any of title, description, severity, isEnabled.
export function updateBusinessRule(ruleId, changes) {
  return requestJson(`${RULES_BASE_PATH}/${ruleId}`, { method: 'PATCH', body: changes })
}

// Returns { configVersion } (status 200, not 204).
export function deleteBusinessRule(ruleId) {
  return requestJson(`${RULES_BASE_PATH}/${ruleId}`, { method: 'DELETE' })
}
