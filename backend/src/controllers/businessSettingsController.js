import {
  getAiSettingsForBusiness,
  replaceAiSettingsForBusiness,
  listConfigVersionsForBusiness,
} from '../services/businessConfigService.js'

export async function getAiSettings(request, response) {
  const settings = await getAiSettingsForBusiness({ businessId: request.authenticatedUser.businessId })
  response.status(200).json({ settings })
}

export async function replaceAiSettings(request, response) {
  const { settings, configVersion } = await replaceAiSettingsForBusiness({
    businessId: request.authenticatedUser.businessId,
    staffUserId: request.authenticatedUser.id,
    settings: request.validatedBody,
  })
  response.status(200).json({ settings, configVersion })
}

export async function listConfigVersions(request, response) {
  const configVersions = await listConfigVersionsForBusiness({
    businessId: request.authenticatedUser.businessId,
    limit: request.validatedQuery.limit,
  })
  response.status(200).json({ configVersions })
}
