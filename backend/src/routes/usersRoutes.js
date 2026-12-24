import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import { validateCreateInvitationMiddleware } from '../middleware/validateCreateInvitationMiddleware.js'
import { validateUserIdMiddleware } from '../middleware/validateUserIdMiddleware.js'
import { validateInvitationIdMiddleware } from '../middleware/validateInvitationIdMiddleware.js'
import { validateUpdateUserRoleMiddleware } from '../middleware/validateUpdateUserRoleMiddleware.js'
import { validateTransferOwnershipMiddleware } from '../middleware/validateTransferOwnershipMiddleware.js'
import { rateLimit, RATE_LIMIT_RULES } from '../rateLimiting/rateLimitMiddleware.js'
import { OWNER_ROLE, STAFF_MANAGER_ROLES } from '../utils/userRoles.js'
import { createUsersController } from '../controllers/usersController.js'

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
  usersRoutes.post('/invitations', requireStaffManager, validateCreateInvitationMiddleware, createInvitation)
  usersRoutes.delete('/invitations/:invitationId', requireStaffManager, validateInvitationIdMiddleware, deleteInvitation)
  usersRoutes.post(
    '/invitations/:invitationId/resend',
    requireStaffManager,
    validateInvitationIdMiddleware,
    resendInvitation,
  )
  // Owner only (#207); the owner confirms with their password.
  usersRoutes.post(
    '/ownership-transfer',
    requireRoleMiddleware([OWNER_ROLE]),
    rateLimit(RATE_LIMIT_RULES.transferOwnership),
    validateTransferOwnershipMiddleware,
    transferOwnership,
  )
  usersRoutes.patch(
    '/:userId',
    requireStaffManager,
    validateUserIdMiddleware,
    validateUpdateUserRoleMiddleware,
    updateUserRole,
  )
  usersRoutes.delete('/:userId', requireStaffManager, validateUserIdMiddleware, removeUser)
  return usersRoutes
}
