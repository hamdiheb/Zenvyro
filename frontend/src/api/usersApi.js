import { requestJson } from './apiClient.js'

const USERS_BASE_PATH = '/api/users'

// { users: [{ id, name, email, role }] }. Open to every staff role (the agent picker and activity names).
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
