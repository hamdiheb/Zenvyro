import { readWidgetSettings, updateWidgetSettings } from '../services/widgetSettingsService.js'
import { createOrRotateIdentitySecret, getIdentityVerificationStatus, removeIdentitySecret } from '../services/identityVerificationService.js'
import { getBusinessProfile, rotateWidgetKey, updateBusinessProfile } from '../services/businessService.js'

export async function getBusiness(request, response) {
  const business = await getBusinessProfile({ businessId: request.authenticatedUser.businessId })
  response.status(200).json({ business })
}

export async function updateBusiness(request, response) {
  const business = await updateBusinessProfile({
    businessId: request.authenticatedUser.businessId,
    actorUserId: request.authenticatedUser.id,
    ...request.validatedBody,
  })
  response.status(200).json({ business })
}

export async function getWidgetAppearance(request, response) {
  response.status(200).json({ settings: await readWidgetSettings({ businessId: request.authenticatedUser.businessId }) })
}

export async function putWidgetAppearance(request, response) {
  const settings = await updateWidgetSettings({
    businessId: request.authenticatedUser.businessId,
    actorUserId: request.authenticatedUser.id,
    settings: request.validatedBody,
  })
  response.status(200).json({ settings })
}

export async function rotateBusinessWidgetKey(request, response) {
  const business = await rotateWidgetKey({
    businessId: request.authenticatedUser.businessId,
    actorUserId: request.authenticatedUser.id,
  })
  response.status(200).json({ business })
}

// Signed customer identity (#217). The secret is in the answer of the one request that makes it.
export async function getIdentityVerification(request, response) {
  response.status(200).json({ identityVerification: await getIdentityVerificationStatus({ businessId: request.authenticatedUser.businessId }) })
}

export async function createIdentitySecret(request, response) {
  const identityVerification = await createOrRotateIdentitySecret({
    businessId: request.authenticatedUser.businessId,
    actorUserId: request.authenticatedUser.id,
  })
  response.status(201).json({ identityVerification })
}

export async function deleteIdentitySecret(request, response) {
  await removeIdentitySecret({ businessId: request.authenticatedUser.businessId, actorUserId: request.authenticatedUser.id })
  response.status(204).end()
}
