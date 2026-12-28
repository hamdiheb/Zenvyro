import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'

// Who may do what, where it depends on more than the route (#185). A route that is open to one role only uses
// requireRoleMiddleware. Pure rules: no database, and the caller decides which error to throw.

export function isStaffManager(user) {
  return STAFF_MANAGER_ROLES.includes(user?.role)
}

// I-H5 (Q6 default): the assignee, an admin or the owner may reply. Anyone may reply in an unassigned
// conversation; sending there assigns it to them.
export function canReplyInConversation(user, conversationRow) {
  return isStaffManager(user) || conversationRow.assigned_agent_id === null || conversationRow.assigned_agent_id === user.id
}

// Q8: any staff member may hand back unless the business restricts it to owners and admins.
export function canHandBackToAi(user, { handBackPolicy }) {
  return handBackPolicy !== 'managers_only' || isStaffManager(user)
}

// When the review of a reply failed, who may send it anyway.
export function canSendUnreviewed(user, { copilotBypassPolicy }) {
  return copilotBypassPolicy === 'all_staff' || (copilotBypassPolicy === 'managers_only' && isStaffManager(user))
}
