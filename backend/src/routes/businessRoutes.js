import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import { validateUpdateBusinessMiddleware } from '../middleware/validateUpdateBusinessMiddleware.js'
import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'
import { getBusiness, updateBusiness, rotateBusinessWidgetKey } from '../controllers/businessController.js'

// Mounted at /api/business in app.js: the caller's own business (#199). Owners and admins only.
export const businessRoutes = Router()

businessRoutes.use(requireSessionMiddleware, requireRoleMiddleware(STAFF_MANAGER_ROLES))
businessRoutes.get('/', getBusiness)
businessRoutes.patch('/', validateUpdateBusinessMiddleware, updateBusiness)
// New widget key; the old one keeps working for 7 days (#202).
businessRoutes.post('/widget-key/rotate', rotateBusinessWidgetKey)
