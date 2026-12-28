import { requestJson } from './apiClient.js'

// Account settings (#206). Every call acts on the signed-in person only, whatever their role.
const ACCOUNT_BASE_PATH = '/api/account'

// { user, pendingEmail: { email, expiresAt } | null, twoStep: { isAvailable, isEnabled, recoveryCodesLeft } }
export function getAccount() {
  return requestJson(ACCOUNT_BASE_PATH)
}

// Returns { user }.
export function updateAccountName({ name }) {
  return requestJson(ACCOUNT_BASE_PATH, { method: 'PATCH', body: { name } })
}

// password is the current one. With email on: 202 { pendingEmail: { email }, message }, and the email changes once
// the link sent to the new address is used. With email off: 200 { user }, changed at once.
// Wrong password 403, address used by another account 409.
export function requestEmailChange({ email, password }) {
  return requestJson(`${ACCOUNT_BASE_PATH}/email-change`, { method: 'POST', body: { email, password } })
}

export function cancelEmailChange() {
  return requestJson(`${ACCOUNT_BASE_PATH}/email-change`, { method: 'DELETE' })
}

// Public: the token comes from the link's URL fragment. Returns { email }.
export function confirmEmailChange({ token }) {
  return requestJson('/api/authentication/confirm-email-change', { method: 'POST', body: { token } })
}

// Ends every other session; this one stays signed in. Returns { endedSessionCount }. Wrong password 403.
export function changePassword({ currentPassword, newPassword }) {
  return requestJson(`${ACCOUNT_BASE_PATH}/password`, { method: 'POST', body: { currentPassword, newPassword } })
}

// Two-step sign-in (#162). password is the current one; a wrong one answers 403.
// Returns { secret, authenticatorUri }. Nothing changes until confirmTwoStepSetup.
export function startTwoStepSetup({ password }) {
  return requestJson(`${ACCOUNT_BASE_PATH}/two-step/setup`, { method: 'POST', body: { password } })
}

// Switches it on and ends every other session. Returns { recoveryCodes }, shown only once.
export function confirmTwoStepSetup({ code }) {
  return requestJson(`${ACCOUNT_BASE_PATH}/two-step/confirm`, { method: 'POST', body: { code } })
}

// The old codes stop working. Returns { recoveryCodes }.
export function renewRecoveryCodes({ password }) {
  return requestJson(`${ACCOUNT_BASE_PATH}/two-step/recovery-codes`, { method: 'POST', body: { password } })
}

export function turnOffTwoStep({ password }) {
  return requestJson(`${ACCOUNT_BASE_PATH}/two-step/turn-off`, { method: 'POST', body: { password } })
}

// { sessions: [{ id, userAgent, createdAt, lastSeenAt, expiresAt, isCurrent }] }, most recently active first.
export function listSessions() {
  return requestJson(`${ACCOUNT_BASE_PATH}/sessions`)
}

export function endSession(sessionId) {
  return requestJson(`${ACCOUNT_BASE_PATH}/sessions/${sessionId}`, { method: 'DELETE' })
}

// Returns { endedSessionCount }.
export function endOtherSessions() {
  return requestJson(`${ACCOUNT_BASE_PATH}/sessions`, { method: 'DELETE' })
}

// { notifications: { newConversations, needsPerson, assignments, escalationEmails } }, each true or false (#224).
export function getNotificationSettings() {
  return requestJson(`${ACCOUNT_BASE_PATH}/notifications`)
}

// changes: any of those settings. Returns them all.
export function updateNotificationSettings(changes) {
  return requestJson(`${ACCOUNT_BASE_PATH}/notifications`, { method: 'PATCH', body: changes })
}
