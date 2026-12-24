import { ApplicationError } from '../utils/applicationError.js'
import { isValidUuid, readBodyText } from '../utils/inputValidation.js'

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
