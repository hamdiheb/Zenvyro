import { ValidationError } from '../shared/errors.js'

// PUT /api/onboarding/dismissal { isDismissed }.
export function validateChecklistDismissalMiddleware(request, _response, nextFunction) {
  const { isDismissed } = request.body ?? {}
  if (typeof isDismissed !== 'boolean') {
    return nextFunction(new ValidationError('isDismissed must be true or false.'))
  }
  request.validatedBody = { isDismissed }
  return nextFunction()
}
