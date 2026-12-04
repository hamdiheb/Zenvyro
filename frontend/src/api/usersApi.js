import { requestJson } from './apiClient.js'

const USERS_BASE_PATH = '/api/users'

// Every staff member of the signed-in user's business: { users: [{ id, name, email, role }] }.
export function listStaffMembers() {
  return requestJson(USERS_BASE_PATH)
}

// Owner/admin only. Returns { invitation, invitationLink? }. invitationLink is present while no mail
// provider sends invitations, so the inviter can share it by hand.
export function inviteStaffMember({ email, role }) {
  return requestJson(`${USERS_BASE_PATH}/invitations`, { method: 'POST', body: { email, role } })
}

// Owner/admin only. The server ends the staff member's sessions when the role changes.
export function changeStaffMemberRole({ userId, role }) {
  return requestJson(`${USERS_BASE_PATH}/${userId}`, { method: 'PATCH', body: { role } })
}

// Owner/admin only. Deletes the user and their sessions.
export function removeStaffMember({ userId }) {
  return requestJson(`${USERS_BASE_PATH}/${userId}`, { method: 'DELETE' })
}
