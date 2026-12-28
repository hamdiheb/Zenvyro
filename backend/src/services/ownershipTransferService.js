import bcrypt from 'bcrypt'
import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../shared/errors.js'
import { ADMIN_ROLE } from '../utils/userRoles.js'
import {
  findUserPasswordHashInBusiness,
  findUserEmailStatusInBusiness,
  findUserInBusiness,
  demoteOwnerToAdmin,
  promoteAdminToOwner,
} from '../repositories/usersRepository.js'
import { findBusinessDeletionStatus } from '../repositories/dataRequestsRepository.js'
import { deleteSessionsForUser } from '../repositories/sessionsRepository.js'
import { recordAuditEvent } from './auditLogService.js'

// Ownership transfer (#207). The owner hands the workspace to one of its admins and becomes an admin themselves.
// Rules:
//   - Only the owner can do it, confirming with their password. A wrong password answers 403 (not 401, which the
//     app reads as "signed out"); the route limits wrong guesses.
//   - The new owner must be an active admin with a confirmed email. An unconfirmed owner would turn the widget off,
//     and an unconfirmed sign-up is deleted after 7 days.
//   - Not while the workspace is scheduled for deletion: cancel that first, so nobody is handed a workspace that is
//     about to disappear.
//   - The new owner's sessions end, like any role change, so they sign in again with the new role. The former owner
//     stays signed in: their role is read from the database on every request.

export const WRONG_PASSWORD_MESSAGE = 'The password is not correct.'
const NEW_OWNER_NOT_FOUND_MESSAGE = 'Staff member not found.'

function toPublicStaffMember(userRow) {
  return { id: userRow.id, name: userRow.name, email: userRow.email, role: userRow.role }
}

export async function transferOwnership({ businessId, ownerUserId, newOwnerUserId, password }) {
  if (newOwnerUserId === ownerUserId) {
    throw new ValidationError('You already own this workspace.')
  }

  const passwordHash = await findUserPasswordHashInBusiness(pool, { businessId, userId: ownerUserId })
  const isPasswordValid = passwordHash ? await bcrypt.compare(password, passwordHash) : false
  if (!isPasswordValid) {
    throw new ForbiddenError(WRONG_PASSWORD_MESSAGE)
  }

  const businessRow = await findBusinessDeletionStatus(pool, { businessId })
  if (businessRow?.deletion_due_at) {
    throw new ConflictError('This workspace is scheduled for deletion. Cancel the deletion first.')
  }

  const newOwnerRow = await findUserInBusiness(pool, { businessId, userId: newOwnerUserId })
  if (!newOwnerRow) {
    throw new NotFoundError(NEW_OWNER_NOT_FOUND_MESSAGE)
  }
  if (newOwnerRow.role !== ADMIN_ROLE) {
    throw new ConflictError('Only an admin can become the owner. Make them an admin first.')
  }
  const emailStatusRow = await findUserEmailStatusInBusiness(pool, { businessId, userId: newOwnerUserId })
  if (!emailStatusRow?.email_verified_at) {
    throw new ConflictError(
      'They need to confirm their email address first. They can send themselves a new link from the banner in the app.',
    )
  }

  return runInTransaction(async (client) => {
    // The demotion is the guard against two transfers at once: the second finds no owner to demote.
    const isDemoted = await demoteOwnerToAdmin(client, { businessId, userId: ownerUserId })
    if (!isDemoted) {
      throw new ConflictError('You are no longer the owner of this workspace.')
    }
    // The WHERE clause checks the role, account and email again, in case they changed since the reads above.
    const promotedRow = await promoteAdminToOwner(client, { businessId, userId: newOwnerUserId })
    if (!promotedRow) {
      throw new ConflictError('This person can no longer become the owner. Reload the Team page and try again.')
    }
    await deleteSessionsForUser(client, newOwnerUserId)
    await recordAuditEvent(client, {
      businessId,
      actorUserId: ownerUserId,
      action: 'team.ownership_transferred',
      targetType: 'user',
      targetId: newOwnerUserId,
    })
    return {
      newOwner: toPublicStaffMember(promotedRow),
      formerOwner: { id: ownerUserId, role: ADMIN_ROLE },
    }
  })
}
