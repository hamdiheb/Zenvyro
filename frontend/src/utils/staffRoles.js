import { t } from '../i18n/staffTexts.js'

// Mirrors backend/src/utils/userRoles.js. The UI hides what a role may not do; the server's 403 is the
// final check.
export const ROLE_LABELS = { owner: t('Owner'), admin: t('Admin'), agent: t('Agent') }

export function isStaffManager(user) {
  return user?.role === 'owner' || user?.role === 'admin'
}

// handBackPolicy: all_staff | managers_only.
export function canHandBackToAi(user, aiSettings) {
  return aiSettings?.handBackPolicy !== 'managers_only' || isStaffManager(user)
}

// copilotBypassPolicy: not_allowed | managers_only | all_staff.
export function canSendUnreviewed(user, aiSettings) {
  const bypassPolicy = aiSettings?.copilotBypassPolicy
  if (bypassPolicy === 'all_staff') {
    return true
  }
  return bypassPolicy === 'managers_only' && isStaffManager(user)
}

// As in "joined the team as an agent".
export const ROLES_WITH_ARTICLE = { owner: t('an owner'), admin: t('an admin'), agent: t('an agent') }
