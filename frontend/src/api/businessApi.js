import { requestJson } from './apiClient.js'

const BUSINESS_PATH = '/api/business'

// Owners and admins only (403 for agents).
// { business: { id, name, slug, widgetKey, allowedWidgetOrigins, privacyNoticeUrl, previousWidgetKeyExpiresAt } }.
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

// The business's own privacy notice, linked in the chat form (#209). https only; an empty text removes the link.
// Returns { business }.
export function updatePrivacyNoticeUrl(privacyNoticeUrl) {
  return requestJson(BUSINESS_PATH, { method: 'PATCH', body: { privacyNoticeUrl } })
}

// A new widget key; the old one keeps working for 7 days (#202). Returns { business }.
export function rotateWidgetKey() {
  return requestJson(`${BUSINESS_PATH}/widget-key/rotate`, { method: 'POST' })
}

// How the chat widget looks and behaves (#208). { settings: { brandColor, position, greeting, launcherText, replyTimeText,
// requireName, requireEmail, offlineMessage, timezone, businessHours, showOnlineStatus, emailReplies,
// showHelpCenter } }. businessHours is null (always
// available) or { monday: { open: '09:00', close: '18:00' } | null, ... }.
export function getWidgetAppearance() {
  return requestJson(`${BUSINESS_PATH}/widget-settings`)
}

// Saves the whole set. An empty text goes back to the default. Returns { settings }.
export function saveWidgetAppearance(settings) {
  return requestJson(`${BUSINESS_PATH}/widget-settings`, { method: 'PUT', body: settings })
}

// Signed customer identity (#217). { identityVerification: { isEnabled, createdAt, rotatedAt } }; the secret is never in it.
export function getIdentityVerification() {
  return requestJson(`${BUSINESS_PATH}/identity-verification`)
}

// Makes the secret, or replaces it (the old signatures stop working). The only answer that holds the secret:
// { identityVerification: { secret, createdAt, rotatedAt } }.
export function createIdentitySecret() {
  return requestJson(`${BUSINESS_PATH}/identity-verification/secret`, { method: 'POST' })
}

export function removeIdentitySecret() {
  return requestJson(`${BUSINESS_PATH}/identity-verification/secret`, { method: 'DELETE' })
}

// The online shop connection (#218). { shop: { isAvailable, isConnected, provider, shopDomain, connectedAt, updatedAt } }.
// The access token is sent once and never comes back.
export function getShopConnection() {
  return requestJson(`${BUSINESS_PATH}/integrations/ecommerce`)
}

export function connectShop({ shopDomain, token }) {
  return requestJson(`${BUSINESS_PATH}/integrations/ecommerce`, { method: 'PUT', body: { shopDomain, token } })
}

export function disconnectShop() {
  return requestJson(`${BUSINESS_PATH}/integrations/ecommerce`, { method: 'DELETE' })
}
