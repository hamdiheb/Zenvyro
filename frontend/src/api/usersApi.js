import { requestJson } from './apiClient.js'

const USERS_BASE_PATH = '/api/users'

// { users: [{ id, name, email, role, isEmailVerified }] }. Open to every staff role (the agent picker and activity names).
export function listStaffUsers() {
  return requestJson(USERS_BASE_PATH)
}

// Owners and admins only. Returns { invitation, invitationLink }. The link is valid for 7 days and is
// present only while email is off (#200); with email on, the invitation is emailed and the link is absent.
export function createInvitation({ email, role }) {
  return requestJson(`${USERS_BASE_PATH}/invitations`, { method: 'POST', body: { email, role } })
}

// role: admin | agent. The owner's role and your own cannot be changed (403). Returns { user }.
export function updateUserRole(userId, role) {
  return requestJson(`${USERS_BASE_PATH}/${userId}`, { method: 'PATCH', body: { role } })
}

// The owner and yourself cannot be removed (403). Returns nothing (204).
export function removeUser(userId) {
  return requestJson(`${USERS_BASE_PATH}/${userId}`, { method: 'DELETE' })
}

// ---- Pending invitations and ownership (#207) ----

// Owners and admins. { invitations: [{ id, email, role, invitedByUserId, createdAt, expiresAt, isExpired }] },
// newest first; expired ones are listed so they can be sent again.
export function listInvitations() {
  return requestJson(`${USERS_BASE_PATH}/invitations`)
}

// The link stops working at once. 404 when it was already accepted or cancelled.
export function cancelInvitation(invitationId) {
  return requestJson(`${USERS_BASE_PATH}/invitations/${invitationId}`, { method: 'DELETE' })
}

// A new link and expiry for the same email and role; the old link stops working. Answers like createInvitation.
export function resendInvitation(invitationId) {
  return requestJson(`${USERS_BASE_PATH}/invitations/${invitationId}/resend`, { method: 'POST' })
}

// The owner only. userId: an admin with a confirmed email. The owner becomes an admin.
// Returns { newOwner, formerOwner }. Wrong password: 403.
export function transferOwnership({ userId, password }) {
  return requestJson(`${USERS_BASE_PATH}/ownership-transfer`, { method: 'POST', body: { userId, password } })
}
