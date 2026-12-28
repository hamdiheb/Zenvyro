import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import { validateUuidParamMiddleware } from '../middleware/validateUuidParamMiddleware.js'
import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'
import {
  createCannedResponse,
  deleteCannedResponse,
  listCannedResponses,
  updateCannedResponse,
} from '../controllers/cannedResponsesController.js'
import { validate } from '../validation/validate.js'
import { createCannedResponseBody, updateCannedResponseBody } from '../validation/inboxSchemas.js'

// Mounted at /api/canned-responses in app.js. Every staff role reads them, to insert one in the composer; only
// owners and admins write them. There is no endpoint that sends one: the text goes out as a normal reply.
export const cannedResponsesRoutes = Router()
const requireStaffManager = requireRoleMiddleware(STAFF_MANAGER_ROLES)
const validateCannedResponseId = validateUuidParamMiddleware('cannedResponseId', 'Canned response not found.')

cannedResponsesRoutes.use(requireSessionMiddleware)
cannedResponsesRoutes.get('/', listCannedResponses)
cannedResponsesRoutes.post('/', requireStaffManager, validate({ body: createCannedResponseBody }), createCannedResponse)
cannedResponsesRoutes.patch(
  '/:cannedResponseId',
  requireStaffManager,
  validateCannedResponseId,
  validate({ body: updateCannedResponseBody }),
  updateCannedResponse,
)
cannedResponsesRoutes.delete('/:cannedResponseId', requireStaffManager, validateCannedResponseId, deleteCannedResponse)
