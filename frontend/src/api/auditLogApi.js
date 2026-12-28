import { buildQueryString, requestJson } from './apiClient.js'

// The workspace audit log (#211). Owners and admins only (403 for agents).
// filters: action (a kind such as "team", or a full action), actorUserId, from and until (dates as UTC text), cursor, limit.
// Returns { events: [{ id, action, actor: { id, name } | null, targetType, targetId, details, createdAt }], nextCursor }.
/** @param {{ until?: string, [filterName: string]: any }} [filters] */
export function listAuditEvents({ until, ...filters } = {}) {
  return requestJson(`/api/audit-log${buildQueryString({ ...filters, to: until })}`)
}
