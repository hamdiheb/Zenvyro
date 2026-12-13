import { ApplicationError } from '../utils/applicationError.js'
import { readBodyText } from '../utils/inputValidation.js'
import { BUSINESS_NAME_MINIMUM_LENGTH, BUSINESS_NAME_MAXIMUM_LENGTH } from '../utils/businessValues.js'

// PATCH /api/business: only the name can change (#199). The widget key is not editable here: changing it would
// break every site where the widget is installed.
export function validateUpdateBusinessMiddleware(request, _response, nextFunction) {
  const name = readBodyText(request.body, 'name').trim()
  if (name.length < BUSINESS_NAME_MINIMUM_LENGTH || name.length > BUSINESS_NAME_MAXIMUM_LENGTH) {
    return nextFunction(
      new ApplicationError(
        400,
        `name must be ${BUSINESS_NAME_MINIMUM_LENGTH} to ${BUSINESS_NAME_MAXIMUM_LENGTH} characters.`,
      ),
    )
  }
  request.validatedBody = { name }
  return nextFunction()
}
