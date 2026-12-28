import {
  getAiSettingsForBusiness,
  replaceAiSettingsForBusiness,
  listConfigVersionsForBusiness,
  restoreConfigVersionForBusiness,
} from '../services/businessConfigService.js'
import { getAiUsageForBusiness } from '../services/aiUsageService.js'

// GET /api/business-settings/ai-usage (owners and admins): tokens and calls against the AI limits (#146).
export async function getAiUsage(request, response) {
  const usage = await getAiUsageForBusiness({ businessId: request.authenticatedUser.businessId })
  response.status(200).json({ usage })
}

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

// POST /api/business-config-versions/:configVersionId/restore (owners and admins): answers the new version (#234).
export async function restoreConfigVersion(request, response) {
  const configVersion = await restoreConfigVersionForBusiness({
    businessId: request.authenticatedUser.businessId,
    staffUserId: request.authenticatedUser.id,
    configVersionId: request.params.configVersionId,
  })
  response.status(201).json({ configVersion })
}
