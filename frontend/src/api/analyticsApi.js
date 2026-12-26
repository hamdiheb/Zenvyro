import { buildQueryString, requestJson } from './apiClient.js'

// The analytics numbers (#215). Owners and admins only (403 for agents). from and to are days (2027-03-15), both included, UTC.
// Returns { range, volume, firstReplySeconds, resolutionSeconds, resolvedBy, escalations, rules, reviewBypasses, csat, aiUsage }.
export function getAnalytics({ from, to } = {}) {
  return requestJson(`/api/analytics${buildQueryString({ from, to })}`)
}
