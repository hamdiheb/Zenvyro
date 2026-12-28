import { requestJson } from './apiClient.js'

const AUTHENTICATION_BASE_PATH = '/api/authentication'

export function signUpBusinessOwner({ businessName, name, email, password }) {
  return requestJson(`${AUTHENTICATION_BASE_PATH}/sign-up`, {
    method: 'POST',
    body: { businessName, name, email, password },
  })
}

// { user, business }, or { needsCode: true, challengeToken } when the person has two-step sign-in on (#162).
export function signInStaffUser({ email, password }) {
  return requestJson(`${AUTHENTICATION_BASE_PATH}/sign-in`, { method: 'POST', body: { email, password } })
}

// code: from the authenticator app, or a recovery code. A wrong one answers 400; 401 means start again.
export function signInWithCode({ challengeToken, code }) {
  return requestJson(`${AUTHENTICATION_BASE_PATH}/sign-in/code`, { method: 'POST', body: { challengeToken, code } })
}

// The token comes from the invitation link's URL fragment. It signs the new staff member in.
export function acceptStaffInvitation({ token, name, password }) {
  return requestJson(`${AUTHENTICATION_BASE_PATH}/accept-invitation`, { method: 'POST', body: { token, name, password } })
}

// What the invitation page shows before accepting (#207): { invitation: { businessName, email, role, inviterName } }.
// An unknown, used or expired token gets 400.
export function previewStaffInvitation({ token }) {
  return requestJson(`${AUTHENTICATION_BASE_PATH}/invitation-preview`, { method: 'POST', body: { token } })
}

export function fetchCurrentUser() {
  return requestJson(`${AUTHENTICATION_BASE_PATH}/me`)
}

export function signOutStaffUser() {
  return requestJson(`${AUTHENTICATION_BASE_PATH}/sign-out`, { method: 'POST' })
}

// Always answers 202 with the same message, whether or not the email has an account (#201).
export function requestPasswordReset({ email }) {
  return requestJson(`${AUTHENTICATION_BASE_PATH}/forgot-password`, { method: 'POST', body: { email } })
}

// The token comes from the reset link's URL fragment. Ends every session of the user; it does not sign in.
export function resetPassword({ token, password }) {
  return requestJson(`${AUTHENTICATION_BASE_PATH}/reset-password`, { method: 'POST', body: { token, password } })
}

// Confirms an email address with the token from a verify link (#205). No session needed. Returns { emailVerifiedAt }.
export function verifyEmail({ token }) {
  return requestJson(`${AUTHENTICATION_BASE_PATH}/verify-email`, { method: 'POST', body: { token } })
}

// Sends the signed-in user a new verify link (#205). 409 once confirmed, 429 after 3 in an hour.
export function resendVerificationEmail() {
  return requestJson(`${AUTHENTICATION_BASE_PATH}/verification-email`, { method: 'POST' })
}
