// Mirrors backend/src/utils/userRoles.js.
export const ROLE_LABELS = { owner: 'Owner', admin: 'Admin', agent: 'Agent' }

// Owners and admins manage staff. Each business has exactly one owner, created at sign-up.
export const STAFF_MANAGER_ROLES = ['owner', 'admin']

// Roles an invitation or a role change can grant.
export const ASSIGNABLE_ROLE_OPTIONS = [
  { value: 'agent', label: 'Agent' },
  { value: 'admin', label: 'Admin' },
]

export function canManageStaff(currentUser) {
  return STAFF_MANAGER_ROLES.includes(currentUser?.role)
}
