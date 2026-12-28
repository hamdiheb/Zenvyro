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
import { validateShopConnectionMiddleware } from '../middleware/validateShopConnectionMiddleware.js'
import { validateRoutingMiddleware } from '../middleware/validateTeamMiddleware.js'
import { getRoutingSettings, putRoutingSettings } from '../controllers/teamsController.js'
import { validateWidgetAppearanceMiddleware } from '../middleware/validateWidgetAppearanceMiddleware.js'
import {
  createIdentitySecret,
  deleteIdentitySecret,
  deleteShopConnection,
  getShopConnection,
  putShopConnection,
  getBusiness,
  getIdentityVerification,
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

// Automatic assignment of conversations that need a person (#230).
businessRoutes.get('/routing', getRoutingSettings)
businessRoutes.put('/routing', validateRoutingMiddleware, putRoutingSettings)

// Signed customer identity (#217): the secret the website signs customer ids with. Shown once, when it is made.
businessRoutes.get('/identity-verification', getIdentityVerification)
businessRoutes.post('/identity-verification/secret', rateLimit(RATE_LIMIT_RULES.identitySecret), createIdentitySecret)
businessRoutes.delete('/identity-verification/secret', deleteIdentitySecret)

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
// The online shop (#218): connect with an access token, see the state, disconnect.
businessRoutes.get('/integrations/ecommerce', getShopConnection)
businessRoutes.put('/integrations/ecommerce', rateLimit(RATE_LIMIT_RULES.connectShop), validateShopConnectionMiddleware, putShopConnection)
businessRoutes.delete('/integrations/ecommerce', deleteShopConnection)
