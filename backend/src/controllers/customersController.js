import { getCustomerForBusiness, listCustomersForBusiness } from '../services/customersService.js'

export async function listCustomers(request, response) {
  const page = await listCustomersForBusiness({ businessId: request.authenticatedUser.businessId, ...request.validatedQuery })
  response.status(200).json(page)
}

export async function getCustomer(request, response) {
  const customer = await getCustomerForBusiness({
    businessId: request.authenticatedUser.businessId,
    customerId: request.params.customerId,
  })
  response.status(200).json({ customer })
}
