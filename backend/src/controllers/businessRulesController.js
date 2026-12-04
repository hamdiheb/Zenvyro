import {
  listRulesForBusiness,
  getRuleForBusiness,
  createRuleForBusiness,
  updateRuleForBusiness,
  deleteRuleForBusiness,
} from '../services/businessRulesService.js'

export async function listBusinessRules(request, response) {
  const rules = await listRulesForBusiness({ businessId: request.authenticatedUser.businessId })
  response.status(200).json({ rules })
}

export async function getBusinessRule(request, response) {
  const rule = await getRuleForBusiness({
    businessId: request.authenticatedUser.businessId,
    ruleId: request.params.ruleId,
  })
  response.status(200).json({ rule })
}

// Writes return the config version they created, so the client can show "saved as version N".
export async function createBusinessRule(request, response) {
  const { rule, configVersion } = await createRuleForBusiness({
    businessId: request.authenticatedUser.businessId,
    staffUserId: request.authenticatedUser.id,
    rule: request.validatedBody,
  })
  response.status(201).json({ rule, configVersion })
}

export async function updateBusinessRule(request, response) {
  const { rule, configVersion } = await updateRuleForBusiness({
    businessId: request.authenticatedUser.businessId,
    staffUserId: request.authenticatedUser.id,
    ruleId: request.params.ruleId,
    changes: request.validatedBody,
  })
  response.status(200).json({ rule, configVersion })
}

export async function deleteBusinessRule(request, response) {
  const { configVersion } = await deleteRuleForBusiness({
    businessId: request.authenticatedUser.businessId,
    staffUserId: request.authenticatedUser.id,
    ruleId: request.params.ruleId,
  })
  response.status(200).json({ configVersion })
}
