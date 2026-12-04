import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import { validateUuidParamMiddleware } from '../middleware/validateUuidParamMiddleware.js'
import {
  validateCreateBusinessRuleMiddleware,
  validateUpdateBusinessRuleMiddleware,
} from '../middleware/validateBusinessRuleMiddleware.js'
import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'
import {
  listBusinessRules,
  getBusinessRule,
  createBusinessRule,
  updateBusinessRule,
  deleteBusinessRule,
} from '../controllers/businessRulesController.js'

// Mounted at /api/business-rules in app.js. Every staff role can read; only owners and admins can write.
// Each write creates a new business config version (#40).
export const businessRulesRoutes = Router()
const requireStaffManager = requireRoleMiddleware(STAFF_MANAGER_ROLES)
const validateRuleId = validateUuidParamMiddleware('ruleId', 'Rule not found.')

businessRulesRoutes.use(requireSessionMiddleware)
businessRulesRoutes.get('/', listBusinessRules)
businessRulesRoutes.get('/:ruleId', validateRuleId, getBusinessRule)
businessRulesRoutes.post('/', requireStaffManager, validateCreateBusinessRuleMiddleware, createBusinessRule)
businessRulesRoutes.patch(
  '/:ruleId',
  requireStaffManager,
  validateRuleId,
  validateUpdateBusinessRuleMiddleware,
  updateBusinessRule,
)
businessRulesRoutes.delete('/:ruleId', requireStaffManager, validateRuleId, deleteBusinessRule)
