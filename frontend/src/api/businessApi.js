import { requestJson } from './apiClient.js'

const BUSINESS_PATH = '/api/business'

// Owners and admins only (403 for agents).
// { business: { id, name, slug, widgetKey, allowedWidgetOrigins, previousWidgetKeyExpiresAt } }.
export function getBusiness() {
  return requestJson(BUSINESS_PATH)
}

// Renames the business (2 to 120 characters). The widget key never changes. Returns { business }.
export function renameBusiness(name) {
  return requestJson(BUSINESS_PATH, { method: 'PATCH', body: { name } })
}

// The websites allowed to run the widget (#202). An empty list allows every website. The server normalises the
// addresses (https://Shop.Example/ becomes https://shop.example). Returns { business }.
export function updateAllowedWidgetOrigins(allowedWidgetOrigins) {
  return requestJson(BUSINESS_PATH, { method: 'PATCH', body: { allowedWidgetOrigins } })
}

// A new widget key; the old one keeps working for 7 days (#202). Returns { business }.
export function rotateWidgetKey() {
  return requestJson(`${BUSINESS_PATH}/widget-key/rotate`, { method: 'POST' })
}
