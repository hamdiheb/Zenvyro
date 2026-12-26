import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import { validateAnalyticsQueryMiddleware } from '../middleware/validateAnalyticsQueryMiddleware.js'
import { getAnalytics } from '../services/analyticsService.js'
import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'

// Mounted at /api/analytics in app.js (#215): owners and admins read how the support and the AI are doing.
export const analyticsRoutes = Router()

analyticsRoutes.use(requireSessionMiddleware, requireRoleMiddleware(STAFF_MANAGER_ROLES))
analyticsRoutes.get('/', validateAnalyticsQueryMiddleware, async (request, response) => {
  const { from, until } = request.validatedQuery
  response.status(200).json(await getAnalytics({ businessId: request.authenticatedUser.businessId, from, until }))
})
