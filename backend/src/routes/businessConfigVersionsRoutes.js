import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { validateListConfigVersionsMiddleware } from '../middleware/validateListConfigVersionsMiddleware.js'
import { listConfigVersions } from '../controllers/businessSettingsController.js'

// Mounted at /api/business-config-versions in app.js. Read-only: versions are written by the rules and
// settings endpoints, never directly.
export const businessConfigVersionsRoutes = Router()

businessConfigVersionsRoutes.use(requireSessionMiddleware)
businessConfigVersionsRoutes.get('/', validateListConfigVersionsMiddleware, listConfigVersions)
