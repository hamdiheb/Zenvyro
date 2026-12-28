import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import { validateListConfigVersionsMiddleware } from '../middleware/validateListConfigVersionsMiddleware.js'
import { validateUuidParamMiddleware } from '../middleware/validateUuidParamMiddleware.js'
import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'
import { listConfigVersions, restoreConfigVersion } from '../controllers/businessSettingsController.js'

// Mounted at /api/business-config-versions in app.js. A version is never changed or deleted: the rules and settings
// endpoints write new ones, and so does restoring an old one (#234).
export const businessConfigVersionsRoutes = Router()

businessConfigVersionsRoutes.use(requireSessionMiddleware)
businessConfigVersionsRoutes.get('/', validateListConfigVersionsMiddleware, listConfigVersions)
businessConfigVersionsRoutes.post(
  '/:configVersionId/restore',
  requireRoleMiddleware(STAFF_MANAGER_ROLES),
  validateUuidParamMiddleware('configVersionId', 'Version not found.'),
  restoreConfigVersion,
)
