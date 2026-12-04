import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import { validateReplaceAiSettingsMiddleware } from '../middleware/validateAiSettingsMiddleware.js'
import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'
import { getAiSettings, replaceAiSettings } from '../controllers/businessSettingsController.js'

// Mounted at /api/business-settings in app.js. Every staff role can read; only owners and admins can write.
export const businessSettingsRoutes = Router()

businessSettingsRoutes.use(requireSessionMiddleware)
businessSettingsRoutes.get('/ai', getAiSettings)
businessSettingsRoutes.put(
  '/ai',
  requireRoleMiddleware(STAFF_MANAGER_ROLES),
  validateReplaceAiSettingsMiddleware,
  replaceAiSettings,
)
