import { ApplicationError } from '../utils/applicationError.js'
import { isValidUuid, readBodyText, readQueryText } from '../utils/inputValidation.js'
import { MAXIMUM_RETENTION_MONTHS, MINIMUM_RETENTION_MONTHS } from '../services/retentionService.js'

// Data subject requests (#203).

// A malformed id can never match a row, so it reads as "not found" rather than a database error.
export function validateCustomerIdMiddleware(request, _response, nextFunction) {
  if (!isValidUuid(request.params.customerId ?? '')) {
    return nextFunction(new ApplicationError(404, 'Customer not found.'))
  }
  return nextFunction()
}

// DELETE /api/customers/:customerId: { customerName }, typed by the staff member to confirm.
export function validateDeleteCustomerMiddleware(request, _response, nextFunction) {
  const customerName = readBodyText(request.body, 'customerName')
  if (!customerName.trim()) {
    return nextFunction(new ApplicationError(400, 'Type the customer\'s name to confirm the deletion.'))
  }
  request.validatedBody = { customerName }
  return nextFunction()
}

// POST /api/business/deletion: { businessName, password }, typed by the owner to confirm.
export function validateScheduleWorkspaceDeletionMiddleware(request, _response, nextFunction) {
  const businessName = readBodyText(request.body, 'businessName')
  const password = readBodyText(request.body, 'password')
  if (!businessName.trim() || !password) {
    return nextFunction(new ApplicationError(400, 'Type the workspace name and your password to confirm.'))
  }
  request.validatedBody = { businessName, password }
  return nextFunction()
}

function requireRetentionMonths(months) {
  if (!Number.isInteger(months) || months < MINIMUM_RETENTION_MONTHS || months > MAXIMUM_RETENTION_MONTHS) {
    throw new ApplicationError(
      400,
      `The number of months must be a whole number from ${MINIMUM_RETENTION_MONTHS} to ${MAXIMUM_RETENTION_MONTHS}.`,
    )
  }
  return months
}

// PUT /api/business/retention: { conversationRetentionMonths } (#210).
export function validateSetRetentionMiddleware(request, _response, nextFunction) {
  request.validatedBody = { months: requireRetentionMonths(request.body?.conversationRetentionMonths) }
  return nextFunction()
}

// GET /api/business/retention/preview?months=12
export function validateRetentionPreviewMiddleware(request, _response, nextFunction) {
  const monthsText = readQueryText(request.query, 'months')
  request.validatedQuery = { months: requireRetentionMonths(/^\d+$/.test(monthsText ?? '') ? Number(monthsText) : NaN) }
  return nextFunction()
}
