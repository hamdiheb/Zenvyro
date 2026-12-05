import { completeJson } from '../ai/aiClient.js'
import { getConfigVersionForBusiness, getActiveConfigForBusiness } from '../services/businessConfigService.js'
import { createRuleEnforcement } from './createRuleEnforcement.js'

// The enforcement module's public entry: `import { reviewText } from '../enforcement/index.js'`.
export const ruleEnforcement = createRuleEnforcement({
  completeJson,
  getConfigVersion: getConfigVersionForBusiness,
  getActiveConfig: getActiveConfigForBusiness,
})

export const { reviewText } = ruleEnforcement
