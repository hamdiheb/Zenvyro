import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import { validateUpdateBusinessMiddleware } from '../middleware/validateUpdateBusinessMiddleware.js'
import {
  validateRetentionPreviewMiddleware,
  validateScheduleWorkspaceDeletionMiddleware,
  validateSetRetentionMiddleware,
} from '../middleware/validateDataRequestMiddleware.js'
import { rateLimit, RATE_LIMIT_RULES } from '../rateLimiting/rateLimitMiddleware.js'
import { OWNER_ROLE, STAFF_MANAGER_ROLES } from '../utils/userRoles.js'
import {
  cancelWorkspaceDeletionHandler,
  getWorkspaceDeletion,
  scheduleWorkspaceDeletionHandler,
} from '../controllers/dataRequestsController.js'
import { getRetention, getRetentionPreview, putRetention } from '../controllers/retentionController.js'
import { validateWidgetAppearanceMiddleware } from '../middleware/validateWidgetAppearanceMiddleware.js'
import {
  getBusiness,
  getWidgetAppearance,
  putWidgetAppearance,
  rotateBusinessWidgetKey,
  updateBusiness,
} from '../controllers/businessController.js'

// Mounted at /api/business in app.js: the caller's own business (#199). Owners and admins only.
export const businessRoutes = Router()

businessRoutes.use(requireSessionMiddleware, requireRoleMiddleware(STAFF_MANAGER_ROLES))
businessRoutes.get('/', getBusiness)
businessRoutes.patch('/', validateUpdateBusinessMiddleware, updateBusiness)
// New widget key; the old one keeps working for 7 days (#202).
businessRoutes.post('/widget-key/rotate', rotateBusinessWidgetKey)
// How the chat widget looks and behaves (#208).
businessRoutes.get('/widget-settings', getWidgetAppearance)
businessRoutes.put('/widget-settings', validateWidgetAppearanceMiddleware, putWidgetAppearance)

// Workspace deletion (#203): scheduled by the owner, carried out 14 days later unless the owner cancels.
const ownerOnly = requireRoleMiddleware([OWNER_ROLE])
businessRoutes.get('/deletion', getWorkspaceDeletion)
businessRoutes.post(
  '/deletion',
  ownerOnly,
  rateLimit(RATE_LIMIT_RULES.scheduleWorkspaceDeletion),
  validateScheduleWorkspaceDeletionMiddleware,
  scheduleWorkspaceDeletionHandler,
)
businessRoutes.delete('/deletion', ownerOnly, cancelWorkspaceDeletionHandler)

// How long resolved conversations are kept (#210). A shorter time deletes data, so only the owner changes it.
businessRoutes.get('/retention', getRetention)
businessRoutes.get('/retention/preview', validateRetentionPreviewMiddleware, getRetentionPreview)
businessRoutes.put('/retention', ownerOnly, validateSetRetentionMiddleware, putRetention)
