import { z } from 'zod'
import { ValidationError } from '../shared/errors.js'
import { isValidUuid } from '../utils/inputValidation.js'
import { decodePaginationCursor, readPageLimit } from '../utils/paginationCursor.js'

// The fields that request schemas are made of (#183). The message is what the client sees, so it names the field.

// optional(): without it zod refuses a missing field before the transform can look at it.
const anything = z.unknown().optional()

// A value that is missing or not a string reads as ''.
export const text = anything.transform((value) => (typeof value === 'string' ? value : ''))
export const trimmedText = text.transform((value) => value.trim())

export const requiredText = (fieldName, maximumLength) =>
  trimmedText.refine((value) => value.length > 0 && value.length <= maximumLength, {
    error: `${fieldName} is required and must be 1 to ${maximumLength} characters.`,
  })

// An empty text becomes null.
export const optionalText = (fieldName, maximumLength) =>
  trimmedText
    .refine((value) => value.length <= maximumLength, { error: `${fieldName} must be at most ${maximumLength} characters.` })
    .transform((value) => value || null)

export const oneOf = (fieldName, allowedValues) =>
  z.enum(allowedValues, { error: `${fieldName} must be one of: ${allowedValues.join(', ')}.` })

export const trueOrFalse = (error) => z.boolean({ error })

export const uuid = (error) => z.string({ error }).refine(isValidUuid, { error })

// An update: only the fields that were sent are checked and returned, and there must be at least one.
export const atLeastOneOf = (shape, error) =>
  z.looseObject({}).transform((input, context) => {
    const sentFields = Object.entries(shape).filter(([name]) => input[name] !== undefined)
    if (sentFields.length === 0) {
      context.addIssue({ code: 'custom', message: error })
      return z.NEVER
    }
    const result = z.object(Object.fromEntries(sentFields)).safeParse(input)
    if (!result.success) {
      context.addIssue({ code: 'custom', message: result.error.issues[0].message })
      return z.NEVER
    }
    return result.data
  })

// Runs a reader that returns a value or throws a ValidationError.
const readWith = (read) =>
  anything.transform((value, context) => {
    try {
      return read(value)
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error
      context.addIssue({ code: 'custom', message: error.message })
      return z.NEVER
    }
  })

// One value of the query string, trimmed. undefined when it is absent.
function readOnce(value) {
  if (value !== undefined && typeof value !== 'string') {
    throw new ValidationError('Each query parameter may appear only once.')
  }
  return value?.trim()
}
// check(value) runs only when there is a value. An absent or empty one becomes null.
export const queryText = (check, error) =>
  readWith((value) => {
    const given = readOnce(value)
    if (given && check && !check(given)) throw new ValidationError(error)
    return given || null
  })
export const pageLimit = readWith((value) => readPageLimit(readOnce(value)))
export const pageCursor = readWith((value) => {
  const given = readOnce(value)
  return given ? decodePaginationCursor(given) : null
})
