import { requestJson } from './apiClient.js'

const BUSINESS_PATH = '/api/business'

// Owners and admins only (403 for agents). { business: { id, name, slug, widgetKey } }.
export function getBusiness() {
  return requestJson(BUSINESS_PATH)
}

// Renames the business (2 to 120 characters). The widget key never changes. Returns { business }.
export function renameBusiness(name) {
  return requestJson(BUSINESS_PATH, { method: 'PATCH', body: { name } })
}
