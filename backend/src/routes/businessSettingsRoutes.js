import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import { validateReplaceAiSettingsMiddleware } from '../middleware/validateAiSettingsMiddleware.js'
import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'
import { getAiSettings, getAiUsage, replaceAiSettings } from '../controllers/businessSettingsController.js'

// Mounted at /api/business-settings in app.js. Every staff role can read; only owners and admins can write.
export const businessSettingsRoutes = Router()

businessSettingsRoutes.use(requireSessionMiddleware)
businessSettingsRoutes.get('/ai', getAiSettings)
// AI usage and limits (#146): owners and admins only.
businessSettingsRoutes.get('/ai-usage', requireRoleMiddleware(STAFF_MANAGER_ROLES), getAiUsage)
businessSettingsRoutes.put(
  '/ai',
  requireRoleMiddleware(STAFF_MANAGER_ROLES),
  validateReplaceAiSettingsMiddleware,
  replaceAiSettings,
)
