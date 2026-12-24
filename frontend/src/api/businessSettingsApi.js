import { requestJson } from './apiClient.js'

const AI_SETTINGS_PATH = '/api/business-settings/ai'

// { settings: { brandVoiceGuidelines, aiInstructions, escalationRules, defaultMode, copilotBypassPolicy,
// modelTier, handBackPolicy, updatedAt } }. Defaults come back with updatedAt null until a first save.
export function getAiSettings() {
  return requestJson(AI_SETTINGS_PATH)
}

// Replaces every field at once (owners and admins). Returns { settings, configVersion: { id, versionNumber } }.
// baseUpdatedAt: the updatedAt the form was loaded with. 409 when someone saved since (#194); nothing is saved then.
export function replaceAiSettings(settings, { baseUpdatedAt = null } = {}) {
  return requestJson(AI_SETTINGS_PATH, { method: 'PUT', body: { ...settings, baseUpdatedAt } })
}
