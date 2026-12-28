import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import { rateLimit, RATE_LIMIT_RULES } from '../rateLimiting/rateLimitMiddleware.js'
import { OWNER_ROLE, STAFF_MANAGER_ROLES } from '../utils/userRoles.js'
import { createUsersController } from '../controllers/usersController.js'
import { validate } from '../validation/validate.js'
import { createInvitationBody, transferOwnershipBody, updateUserRoleBody } from '../validation/workspaceSchemas.js'
import { validateUuidParamMiddleware } from '../middleware/validateUuidParamMiddleware.js'
import { INVITATION_NOT_FOUND_MESSAGE } from '../services/usersService.js'

const validateUserId = validateUuidParamMiddleware('userId', 'Staff member not found.')
const validateInvitationId = validateUuidParamMiddleware('invitationId', INVITATION_NOT_FOUND_MESSAGE)

// Mounted at /api/users in app.js. Every endpoint needs a staff session.
// Listing staff is open to every role (agent picker); managing staff and invitations is owner/admin only;
// handing over ownership is the owner's alone (#207).
export function createUsersRoutes({ realtimePublisher }) {
  const usersRoutes = Router()
  const requireStaffManager = requireRoleMiddleware(STAFF_MANAGER_ROLES)
  const {
    listUsers,
    createInvitation,
    updateUserRole,
    removeUser,
    listInvitations,
    deleteInvitation,
    resendInvitation,
    transferOwnership,
  } = createUsersController({ realtimePublisher })

  usersRoutes.use(requireSessionMiddleware)
  usersRoutes.get('/', listUsers)
  usersRoutes.get('/invitations', requireStaffManager, listInvitations)
  usersRoutes.post('/invitations', requireStaffManager, validate({ body: createInvitationBody }), createInvitation)
  usersRoutes.delete('/invitations/:invitationId', requireStaffManager, validateInvitationId, deleteInvitation)
  usersRoutes.post(
    '/invitations/:invitationId/resend',
    requireStaffManager,
    validateInvitationId,
    resendInvitation,
  )
  // Owner only (#207); the owner confirms with their password.
  usersRoutes.post(
    '/ownership-transfer',
    requireRoleMiddleware([OWNER_ROLE]),
    rateLimit(RATE_LIMIT_RULES.transferOwnership),
    validate({ body: transferOwnershipBody }),
    transferOwnership,
  )
  usersRoutes.patch(
    '/:userId',
    requireStaffManager,
    validateUserId,
    validate({ body: updateUserRoleBody }),
    updateUserRole,
  )
  usersRoutes.delete('/:userId', requireStaffManager, validateUserId, removeUser)
  return usersRoutes
}
