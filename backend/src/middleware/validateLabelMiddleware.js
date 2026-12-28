import { ValidationError } from '../shared/errors.js'
import { readBodyText } from '../utils/inputValidation.js'
import {
  LABEL_NAME_MAXIMUM_LENGTH,
  DEFAULT_LABEL_COLOR_HEX,
  LABEL_COLOR_HEX_PATTERN,
} from '../utils/labelValues.js'

// Create needs a name and has a default colour. Update takes one or both, and leaves an absent field unchanged.
function buildLabelValidator({ isUpdate }) {
  return function validateLabel(request, _response, nextFunction) {
    const hasName = request.body?.name !== undefined
    const hasColorHex = request.body?.colorHex !== undefined
    if (isUpdate && !hasName && !hasColorHex) {
      return nextFunction(new ValidationError('Send name, colorHex, or both.'))
    }

    const validatedBody = isUpdate ? {} : { colorHex: DEFAULT_LABEL_COLOR_HEX }
    if (hasName || !isUpdate) {
      const name = readBodyText(request.body, 'name').trim()
      if (name.length === 0 || name.length > LABEL_NAME_MAXIMUM_LENGTH) {
        return nextFunction(
          new ValidationError(`name is required and must be 1 to ${LABEL_NAME_MAXIMUM_LENGTH} characters.`),
        )
      }
      validatedBody.name = name
    }
    if (hasColorHex) {
      const colorHex = readBodyText(request.body, 'colorHex')
      if (!LABEL_COLOR_HEX_PATTERN.test(colorHex)) {
        return nextFunction(new ValidationError('colorHex must be a hex colour such as #4a6cf7.'))
      }
      validatedBody.colorHex = colorHex
    }
    request.validatedBody = validatedBody
    return nextFunction()
  }
}

export const validateCreateLabelMiddleware = buildLabelValidator({ isUpdate: false })
export const validateUpdateLabelMiddleware = buildLabelValidator({ isUpdate: true })
