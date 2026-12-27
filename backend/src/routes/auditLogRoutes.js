import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import { validateAuditLogQueryMiddleware } from '../middleware/validateAuditLogQueryMiddleware.js'
import { listAuditEvents } from '../services/auditLogService.js'
import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'

// Mounted at /api/audit-log in app.js (#211): owners and admins read what happened in their workspace. Nobody writes
// here: events are written by the actions themselves.
export const auditLogRoutes = Router()

auditLogRoutes.use(requireSessionMiddleware, requireRoleMiddleware(STAFF_MANAGER_ROLES))
auditLogRoutes.get('/', validateAuditLogQueryMiddleware, async (request, response) => {
  const { filters, limit } = request.validatedQuery
  response.status(200).json(await listAuditEvents({ businessId: request.authenticatedUser.businessId, filters, limit }))
})
