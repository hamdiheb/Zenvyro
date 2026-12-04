import { requestJson, buildQueryString } from './apiClient.js'

const CONFIG_VERSIONS_BASE_PATH = '/api/business-config-versions'
export const CONFIG_VERSION_LIST_LIMIT = 50

// Read-only history, newest first (no cursor). Each version is
// { id, versionNumber, snapshot: { settings, rules }, createdByUserId, createdAt, isActive }.
export function listConfigVersions({ limit = CONFIG_VERSION_LIST_LIMIT } = {}) {
  return requestJson(`${CONFIG_VERSIONS_BASE_PATH}${buildQueryString({ limit })}`)
}
