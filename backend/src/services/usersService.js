import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { environmentConfig } from '../config/environmentConfig.js'
import { ConflictError, ForbiddenError, NotFoundError } from '../shared/errors.js'
import { OWNER_ROLE } from '../utils/userRoles.js'
import {
  findUsersForBusiness,
  findUserByEmail,
  findUserInBusiness,
  updateUserRoleInBusiness,
  deactivateUserInBusiness,
} from '../repositories/usersRepository.js'
import { deleteSessionsForUser } from '../repositories/sessionsRepository.js'
import { unassignConversationsFromUser } from '../repositories/conversationsRepository.js'
import {
  deleteOpenInvitationForEmail,
  insertInvitation,
  findOpenInvitationsForBusiness,
  findOpenInvitationInBusiness,
  deleteOpenInvitationInBusiness,
  deleteOpenInvitationsSentByUser,
} from '../repositories/userInvitationsRepository.js'
import { recordAuditEvent } from './auditLogService.js'
import { generateSessionToken, hashSessionToken } from './sessionTokenService.js'
import { enqueueEmail } from '../email/emailDeliveryJob.js'
import { isEmailDeliveryEnabled } from '../email/emailTransport.js'
import { UNIQUE_VIOLATION_CODE } from '../db/databaseErrors.js'
import { runAcrossBusinesses } from '../db/tenantContext.js'

const STAFF_MEMBER_NOT_FOUND_MESSAGE = 'Staff member not found.'
export const INVITATION_NOT_FOUND_MESSAGE = 'Invitation not found. It may have been accepted or cancelled.'

// isEmailVerified is present only where the row carries it (the staff list): an owner can hand the workspace
// only to an admin with a confirmed email (#207).
function toPublicStaffMember(userRow) {
  const staffMember = { id: userRow.id, name: userRow.name, email: userRow.email, role: userRow.role }
  if (userRow.email_verified_at !== undefined) {
    staffMember.isEmailVerified = userRow.email_verified_at !== null
  }
  return staffMember
}

function toPublicInvitation(invitationRow) {
  return {
    id: invitationRow.id,
    email: invitationRow.email,
    role: invitationRow.role,
    invitedByUserId: invitationRow.invited_by_user_id,
    createdAt: invitationRow.created_at,
    expiresAt: invitationRow.expires_at,
    isExpired: new Date(invitationRow.expires_at) <= new Date(),
  }
}

// The token travels in the URL fragment (#), which browsers never send to servers or in Referer headers.
function buildInvitationLink(invitationToken) {
  return `${environmentConfig.staffAppBaseUrl}/accept-invitation#token=${invitationToken}`
}

// Staff are listed for the agent picker. Only members of the caller's business are returned.
export async function listStaffForBusiness({ businessId }) {
  const userRows = await findUsersForBusiness(pool, { businessId })
  return userRows.map(toPublicStaffMember)
}

// Creates a single-use, expiring invitation. Only the token's hash is stored.
// Each staff member belongs to one business (Q1), so an email that already has an account is refused.
export async function inviteStaffMember({ business, inviter, email, role }) {
  // An account of any business counts, so this looks across them (#243).
  const existingUserRow = await runAcrossBusinesses(() => findUserByEmail(pool, email))
  if (existingUserRow?.business_id === business.id) {
    throw new ConflictError('This person is already a staff member of your business.')
  }
  if (existingUserRow) {
    // Never say that the address has an account elsewhere (#153). The inviter only needs to know what to do.
    throw new ConflictError('This email address cannot be invited. Ask the person for a different one.')
  }

  const invitationToken = generateSessionToken()
  const invitationLink = buildInvitationLink(invitationToken)
  // With email on, the invitation is emailed (queued in the same transaction) and the link stays out of the
  // response. With email off, the inviter gets the link and shares it themselves.
  const isEmailed = isEmailDeliveryEnabled()
  let invitationRow
  try {
    invitationRow = await runInTransaction(async (client) => {
      await deleteOpenInvitationForEmail(client, { businessId: business.id, email })
      const insertedRow = await insertInvitation(client, {
        businessId: business.id,
        email,
        role,
        tokenHash: hashSessionToken(invitationToken),
        invitedByUserId: inviter.id,
        durationSeconds: environmentConfig.invitationDurationSeconds,
        isEmailed,
      })
      await recordAuditEvent(client, {
        businessId: business.id,
        actorUserId: inviter.id,
        action: 'team.invitation_sent',
        targetType: 'invitation',
        targetId: insertedRow.id,
        details: { role },
      })
      if (isEmailed) {
        await enqueueEmail(client, {
          businessId: business.id,
          template: 'invitation',
          recipient: email,
          data: { invitationLink, businessName: business.name, inviterName: inviter.name, role },
        })
      }
      return insertedRow
    })
  } catch (error) {
    // Two invitations for the same email at the same moment: the unique index lets only one through.
    if (error.code === UNIQUE_VIOLATION_CODE) {
      throw new ConflictError('An invitation for this email was just created. Please try again.')
    }
    throw error
  }

  return {
    invitation: toPublicInvitation(invitationRow),
    invitationLink: isEmailed ? undefined : invitationLink,
  }
}

// Changes another staff member's role and ends all their sessions, so the new role applies at once.
// Invitations they sent are cancelled too (#152): those were sent with the old role's authority.
// The owner's role and your own role cannot be changed here.
// Returns { user, hasEndedSessions }: the caller closes the user's live sockets when sessions ended (#147).
export async function changeStaffMemberRole({ businessId, actingUserId, userId, role }) {
  if (userId === actingUserId) {
    throw new ForbiddenError('You cannot change your own role.')
  }

  return runInTransaction(async (client) => {
    const targetUserRow = await findUserInBusiness(client, { businessId, userId })
    if (!targetUserRow) {
      throw new NotFoundError(STAFF_MEMBER_NOT_FOUND_MESSAGE)
    }
    if (targetUserRow.role === OWNER_ROLE) {
      throw new ForbiddenError("The owner's role cannot be changed.")
    }
    if (targetUserRow.role === role) {
      return { user: toPublicStaffMember(targetUserRow), hasEndedSessions: false }
    }

    // The WHERE clause also refuses the owner, in case the role changed since the read above.
    const updatedUserRow = await updateUserRoleInBusiness(client, { businessId, userId, role })
    if (!updatedUserRow) {
      throw new NotFoundError(STAFF_MEMBER_NOT_FOUND_MESSAGE)
    }
    await deleteSessionsForUser(client, userId)
    await deleteOpenInvitationsSentByUser(client, { businessId, userId })
    await recordAuditEvent(client, {
      businessId,
      actorUserId: actingUserId,
      action: 'team.role_changed',
      targetType: 'user',
      targetId: userId,
      details: { previousRole: targetUserRow.role, newRole: role },
    })
    return { user: toPublicStaffMember(updatedUserRow), hasEndedSessions: true }
  })
}

// Removes another staff member (#175): they are deactivated, not deleted, so the replies, approvals and
// versions they made keep their author. In one transaction: no more sign-in, every session ends, and their
// conversations go back to the unassigned queue, and the invitations they sent stop working (#152).
// The owner and yourself cannot be removed.
export async function removeStaffMember({ businessId, actingUserId, userId }) {
  if (userId === actingUserId) {
    throw new ForbiddenError('You cannot remove yourself.')
  }

  const targetUserRow = await findUserInBusiness(pool, { businessId, userId })
  if (!targetUserRow) {
    throw new NotFoundError(STAFF_MEMBER_NOT_FOUND_MESSAGE)
  }
  if (targetUserRow.role === OWNER_ROLE) {
    throw new ForbiddenError('The owner cannot be removed.')
  }

  await runInTransaction(async (client) => {
    const deactivatedCount = await deactivateUserInBusiness(client, { businessId, userId })
    if (deactivatedCount === 0) {
      throw new NotFoundError(STAFF_MEMBER_NOT_FOUND_MESSAGE)
    }
    await deleteSessionsForUser(client, userId)
    await unassignConversationsFromUser(client, { businessId, userId })
    await deleteOpenInvitationsSentByUser(client, { businessId, userId })
    await recordAuditEvent(client, {
      businessId,
      actorUserId: actingUserId,
      action: 'team.member_removed',
      targetType: 'user',
      targetId: userId,
      details: { role: targetUserRow.role },
    })
  })
}

// ---- Pending invitations (#207) ----

export async function listOpenInvitations({ businessId }) {
  const invitationRows = await findOpenInvitationsForBusiness(pool, { businessId })
  return invitationRows.map(toPublicInvitation)
}

// The link stops working at once. Someone who already accepted is a staff member: remove them on the Team page instead.
export async function cancelInvitation({ businessId, actingUserId, invitationId }) {
  await runInTransaction(async (client) => {
    if (!(await deleteOpenInvitationInBusiness(client, { businessId, invitationId }))) {
      throw new NotFoundError(INVITATION_NOT_FOUND_MESSAGE)
    }
    await recordAuditEvent(client, {
      businessId,
      actorUserId: actingUserId,
      action: 'team.invitation_cancelled',
      targetType: 'invitation',
      targetId: invitationId,
    })
  })
}

// Sends the invitation again with a new link and a new expiry: the old link stops working. Works for expired ones too.
export async function resendInvitation({ business, inviter, invitationId }) {
  const invitationRow = await findOpenInvitationInBusiness(pool, { businessId: business.id, invitationId })
  if (!invitationRow) {
    throw new NotFoundError(INVITATION_NOT_FOUND_MESSAGE)
  }
  return inviteStaffMember({ business, inviter, email: invitationRow.email, role: invitationRow.role })
}
