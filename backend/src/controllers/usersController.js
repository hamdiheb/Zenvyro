import {
  listStaffForBusiness,
  inviteStaffMember,
  changeStaffMemberRole,
  removeStaffMember,
  listOpenInvitations,
  cancelInvitation,
  resendInvitation,
} from '../services/usersService.js'
import { transferOwnership } from '../services/ownershipTransferService.js'

// realtimePublisher: closes the live sockets of a staff member whose sessions ended (#147).
export function createUsersController({ realtimePublisher }) {
  async function listUsers(request, response) {
    const users = await listStaffForBusiness({ businessId: request.authenticatedUser.businessId })
    response.status(200).json({ users })
  }

  // invitationLink is present only while email is off; with email on, the invitation is emailed (#200).
  async function createInvitation(request, response) {
    const { invitation, invitationLink } = await inviteStaffMember({
      business: request.authenticatedBusiness,
      inviter: request.authenticatedUser,
      email: request.validatedBody.email,
      role: request.validatedBody.role,
    })
    response.status(201).json({ invitation, invitationLink })
  }

  async function updateUserRole(request, response) {
    const { user, hasEndedSessions } = await changeStaffMemberRole({
      businessId: request.authenticatedUser.businessId,
      actingUserId: request.authenticatedUser.id,
      userId: request.params.userId,
      role: request.validatedBody.role,
    })
    if (hasEndedSessions) {
      realtimePublisher.publish([{ type: 'user.sessions_ended', businessId: request.authenticatedUser.businessId, userId: user.id }])
    }
    response.status(200).json({ user })
  }

  async function removeUser(request, response) {
    await removeStaffMember({
      businessId: request.authenticatedUser.businessId,
      actingUserId: request.authenticatedUser.id,
      userId: request.params.userId,
    })
    realtimePublisher.publish([
      { type: 'user.sessions_ended', businessId: request.authenticatedUser.businessId, userId: request.params.userId },
    ])
    response.status(204).end()
  }

  // Pending invitations (#207).
  async function listInvitations(request, response) {
    const invitations = await listOpenInvitations({ businessId: request.authenticatedUser.businessId })
    response.status(200).json({ invitations })
  }

  async function deleteInvitation(request, response) {
    await cancelInvitation({
      businessId: request.authenticatedUser.businessId,
      actingUserId: request.authenticatedUser.id,
      invitationId: request.params.invitationId,
    })
    response.status(204).end()
  }

  // A new link and expiry for the same email and role; answers like createInvitation.
  async function resendInvitationHandler(request, response) {
    const { invitation, invitationLink } = await resendInvitation({
      business: request.authenticatedBusiness,
      inviter: request.authenticatedUser,
      invitationId: request.params.invitationId,
    })
    response.status(201).json({ invitation, invitationLink })
  }

  // The owner hands the workspace to an admin (#207). The new owner's sessions ended, so their sockets close too.
  async function transferOwnershipHandler(request, response) {
    const { newOwner, formerOwner } = await transferOwnership({
      businessId: request.authenticatedUser.businessId,
      ownerUserId: request.authenticatedUser.id,
      newOwnerUserId: request.validatedBody.userId,
      password: request.validatedBody.password,
    })
    realtimePublisher.publish([
      { type: 'user.sessions_ended', businessId: request.authenticatedUser.businessId, userId: newOwner.id },
    ])
    response.status(200).json({ newOwner, formerOwner })
  }

  return {
    transferOwnership: transferOwnershipHandler,
    listUsers,
    createInvitation,
    updateUserRole,
    removeUser,
    listInvitations,
    deleteInvitation,
    resendInvitation: resendInvitationHandler,
  }
}
