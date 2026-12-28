import { z } from 'zod'
import { NOTIFICATION_SETTING_NAMES } from '../repositories/notificationSettingsRepository.js'
import { isValidEmail, isValidUuid } from '../utils/inputValidation.js'
import { isPossiblePassword } from '../utils/passwordRules.js'
import { ASSIGNABLE_ROLES } from '../utils/userRoles.js'
import { atLeastOneOf, oneOf, pageLimit, text, trimmedText, trueOrFalse } from './fields.js'

// The team, the person's own settings and the setup of the workspace.

// admin or agent: the owner cannot be invited, and nobody can be made owner with a role change.
const role = oneOf('role', ASSIGNABLE_ROLES)
export const createInvitationBody = z.object({
  email: trimmedText.transform((value) => value.toLowerCase()).refine(isValidEmail, { error: 'A valid email is required.' }),
  role,
})
export const updateUserRoleBody = z.object({ role })

// userId is the admin who becomes the owner (#207); password is the owner's own. It is not trimmed: spaces are part of it.
export const transferOwnershipBody = z.object({
  userId: trimmedText.refine(isValidUuid, { error: 'Choose the admin who becomes the owner.' }),
  password: text.refine(isPossiblePassword, { error: 'Enter your password to confirm.' }),
})

// PATCH /api/account/notifications (#224): any of the settings.
export const notificationSettingsBody = atLeastOneOf(
  Object.fromEntries(NOTIFICATION_SETTING_NAMES.map((name) => [name, trueOrFalse('Every notification setting must be true or false.')])),
  `Send at least one of: ${NOTIFICATION_SETTING_NAMES.join(', ')}.`,
)

export const checklistDismissalBody = z.object({ isDismissed: trueOrFalse('isDismissed must be true or false.') })
export const listConfigVersionsQuery = z.object({ limit: pageLimit })
