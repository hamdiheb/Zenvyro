import { getBusinessProfile, renameBusiness } from '../services/businessService.js'

export async function getBusiness(request, response) {
  const business = await getBusinessProfile({ businessId: request.authenticatedUser.businessId })
  response.status(200).json({ business })
}

export async function updateBusiness(request, response) {
  const business = await renameBusiness({ businessId: request.authenticatedUser.businessId, name: request.validatedBody.name })
  response.status(200).json({ business })
}
