import { ApplicationError } from '../utils/applicationError.js'
import {
  AI_DEFAULT_MODES,
  COPILOT_BYPASS_POLICIES,
  HAND_BACK_POLICIES,
  MODEL_TIERS,
  AI_TEXT_SETTING_MAXIMUM_LENGTH,
  ESCALATION_CONDITIONS,
  ESCALATION_ACTIONS,
  ESCALATION_SENTIMENT_VALUES,
  ESCALATION_RULES_MAXIMUM_COUNT,
  ESCALATION_VALUE_MAXIMUM_LENGTH,
} from '../utils/businessConfigValues.js'

const ESCALATION_RULE_KEYS = ['condition', 'value', 'action']

// Returns the cleaned escalation rule, or a message when it is not valid.
function checkEscalationRule(rule, position) {
  const label = `escalationRules[${position}]`
  if (rule === null || typeof rule !== 'object' || Array.isArray(rule)) {
    return { error: `${label} must be an object with condition, value and action.` }
  }
  if (Object.keys(rule).some((key) => !ESCALATION_RULE_KEYS.includes(key))) {
    return { error: `${label} may only have: ${ESCALATION_RULE_KEYS.join(', ')}.` }
  }
  if (!ESCALATION_CONDITIONS.includes(rule.condition)) {
    return { error: `${label}.condition must be one of: ${ESCALATION_CONDITIONS.join(', ')}.` }
  }
  if (!ESCALATION_ACTIONS.includes(rule.action)) {
    return { error: `${label}.action must be one of: ${ESCALATION_ACTIONS.join(', ')}.` }
  }
  const value = typeof rule.value === 'string' ? rule.value.trim() : ''
  if (value.length < 1 || value.length > ESCALATION_VALUE_MAXIMUM_LENGTH) {
    return { error: `${label}.value must be 1 to ${ESCALATION_VALUE_MAXIMUM_LENGTH} characters.` }
  }
  if (rule.condition === 'sentiment' && !ESCALATION_SENTIMENT_VALUES.includes(value)) {
    return { error: `${label}.value must be one of: ${ESCALATION_SENTIMENT_VALUES.join(', ')} for a sentiment rule.` }
  }
  return { rule: { condition: rule.condition, value, action: rule.action } }
}

function checkTextSetting(body, fieldName) {
  const value = body[fieldName]
  if (typeof value !== 'string' || value.length > AI_TEXT_SETTING_MAXIMUM_LENGTH) {
    return `${fieldName} is required and must be text of at most ${AI_TEXT_SETTING_MAXIMUM_LENGTH} characters.`
  }
  return null
}

// PUT replaces the whole settings object, so every field is required.
// Body: { brandVoiceGuidelines, aiInstructions, escalationRules, defaultMode, copilotBypassPolicy, modelTier }
// and optionally handBackPolicy (#43). When it is left out the stored value is kept.
// Optionally baseUpdatedAt (#194): the settings' updatedAt when the form was loaded. When someone saved since,
// the save is refused with 409 instead of silently replacing their change.
export function validateReplaceAiSettingsMiddleware(request, _response, nextFunction) {
  const body = request.body !== null && typeof request.body === 'object' && !Array.isArray(request.body) ? request.body : {}

  const textError = checkTextSetting(body, 'brandVoiceGuidelines') ?? checkTextSetting(body, 'aiInstructions')
  if (textError) {
    return nextFunction(new ApplicationError(400, textError))
  }
  if (!AI_DEFAULT_MODES.includes(body.defaultMode)) {
    return nextFunction(new ApplicationError(400, `defaultMode must be one of: ${AI_DEFAULT_MODES.join(', ')}.`))
  }
  if (!COPILOT_BYPASS_POLICIES.includes(body.copilotBypassPolicy)) {
    return nextFunction(
      new ApplicationError(400, `copilotBypassPolicy must be one of: ${COPILOT_BYPASS_POLICIES.join(', ')}.`),
    )
  }
  if (body.handBackPolicy !== undefined && !HAND_BACK_POLICIES.includes(body.handBackPolicy)) {
    return nextFunction(new ApplicationError(400, `handBackPolicy must be one of: ${HAND_BACK_POLICIES.join(', ')}.`))
  }
  if (!MODEL_TIERS.includes(body.modelTier)) {
    return nextFunction(new ApplicationError(400, `modelTier must be one of: ${MODEL_TIERS.join(', ')}.`))
  }
  if (!Array.isArray(body.escalationRules) || body.escalationRules.length > ESCALATION_RULES_MAXIMUM_COUNT) {
    return nextFunction(
      new ApplicationError(400, `escalationRules must be a list of at most ${ESCALATION_RULES_MAXIMUM_COUNT} rules.`),
    )
  }

  let baseUpdatedAt = null
  if (body.baseUpdatedAt !== undefined && body.baseUpdatedAt !== null) {
    baseUpdatedAt = typeof body.baseUpdatedAt === 'string' ? new Date(body.baseUpdatedAt) : null
    if (!baseUpdatedAt || Number.isNaN(baseUpdatedAt.getTime())) {
      return nextFunction(new ApplicationError(400, 'baseUpdatedAt must be the updatedAt date the settings were loaded with.'))
    }
  }

  const escalationRules = []
  for (const [position, rule] of body.escalationRules.entries()) {
    const checked = checkEscalationRule(rule, position)
    if (checked.error) {
      return nextFunction(new ApplicationError(400, checked.error))
    }
    escalationRules.push(checked.rule)
  }

  request.validatedBody = {
    brandVoiceGuidelines: body.brandVoiceGuidelines.trim(),
    aiInstructions: body.aiInstructions.trim(),
    escalationRules,
    defaultMode: body.defaultMode,
    copilotBypassPolicy: body.copilotBypassPolicy,
    modelTier: body.modelTier,
    handBackPolicy: body.handBackPolicy,
    baseUpdatedAt,
  }
  return nextFunction()
}
