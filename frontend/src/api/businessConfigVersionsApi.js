import { requestJson, buildQueryString } from './apiClient.js'

const CONFIG_VERSIONS_BASE_PATH = '/api/business-config-versions'
export const CONFIG_VERSION_LIST_LIMIT = 50

// The history, newest first (no cursor). Each version is
// { id, versionNumber, snapshot: { settings, rules }, createdByUserId, createdAt, isActive }.
export function listConfigVersions({ limit = CONFIG_VERSION_LIST_LIMIT } = {}) {
  return requestJson(`${CONFIG_VERSIONS_BASE_PATH}${buildQueryString({ limit })}`)
}

// Owners and admins: puts an old version back and saves it as a new one. Answers { configVersion }, the new version.
export function restoreConfigVersion(configVersionId) {
  return requestJson(`${CONFIG_VERSIONS_BASE_PATH}/${configVersionId}/restore`, { method: 'POST' })
}
