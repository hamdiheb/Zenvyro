import { Router } from 'express'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import {
  validateActionDecisionMiddleware,
  validateListActionRequestsMiddleware,
} from '../middleware/validateActionRequestMiddleware.js'
import { validateUuidParamMiddleware } from '../middleware/validateUuidParamMiddleware.js'
import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'

// Mounted at /api/action-requests in app.js (#236). Every staff role reads them and marks an approved one as done; only
// owners and admins decide. A new request is made under its conversation (conversationsRoutes.js).
export function createActionRequestsRoutes({ controller }) {
  const actionRequestsRoutes = Router()
  const requireStaffManager = requireRoleMiddleware(STAFF_MANAGER_ROLES)
  const validateId = validateUuidParamMiddleware('actionRequestId', 'Action request not found.')

  actionRequestsRoutes.use(requireSessionMiddleware)
  actionRequestsRoutes.get('/', validateListActionRequestsMiddleware, controller.listRequests)
  actionRequestsRoutes.post('/:actionRequestId/approve', requireStaffManager, validateId, validateActionDecisionMiddleware, controller.approveRequest)
  actionRequestsRoutes.post('/:actionRequestId/reject', requireStaffManager, validateId, validateActionDecisionMiddleware, controller.rejectRequest)
  actionRequestsRoutes.post('/:actionRequestId/complete', validateId, controller.completeRequest)
  return actionRequestsRoutes
}
