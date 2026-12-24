import { getBusinessProfile, rotateWidgetKey, updateBusinessProfile } from '../services/businessService.js'

export async function getBusiness(request, response) {
  const business = await getBusinessProfile({ businessId: request.authenticatedUser.businessId })
  response.status(200).json({ business })
}

export async function updateBusiness(request, response) {
  const business = await updateBusinessProfile({
    businessId: request.authenticatedUser.businessId,
    ...request.validatedBody,
  })
  response.status(200).json({ business })
}

export async function rotateBusinessWidgetKey(request, response) {
  const business = await rotateWidgetKey({ businessId: request.authenticatedUser.businessId })
  response.status(200).json({ business })
}
