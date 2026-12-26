import { ValidationError } from '../shared/errors.js'
import { NOTIFICATION_SETTING_NAMES } from '../repositories/notificationSettingsRepository.js'

// PATCH /api/account/notifications (#224): any of the settings, each true or false.
export function validateNotificationSettingsMiddleware(request, _response, nextFunction) {
  const body = request.body ?? {}
  const settingNames = NOTIFICATION_SETTING_NAMES.filter((name) => body[name] !== undefined)
  if (settingNames.length === 0) {
    return nextFunction(new ValidationError(`Send at least one of: ${NOTIFICATION_SETTING_NAMES.join(', ')}.`))
  }
  if (settingNames.some((name) => typeof body[name] !== 'boolean')) {
    return nextFunction(new ValidationError('Every notification setting must be true or false.'))
  }
  request.validatedBody = Object.fromEntries(settingNames.map((name) => [name, body[name]]))
  return nextFunction()
}
