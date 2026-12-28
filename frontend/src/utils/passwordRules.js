import { t } from '../i18n/staffTexts.js'

// Mirrors backend/src/utils/passwordRules.js (#162), so most mistakes show before a request. The backend also refuses
// common passwords; that list lives only there.
const PASSWORD_MINIMUM_LENGTH = 8
// The limit is in bytes: accented letters take 2 and emoji 4.
const PASSWORD_MAXIMUM_BYTES = 72

// The message for a password someone wants to set, or '' when it looks fine.
export function findNewPasswordProblem(password) {
  if (password.length < PASSWORD_MINIMUM_LENGTH) {
    return t('Password must be at least 8 characters.')
  }
  if (new TextEncoder().encode(password).length > PASSWORD_MAXIMUM_BYTES) {
    return t('Password is too long. Use at most 72 characters, fewer with accents or emoji.')
  }
  return ''
}
