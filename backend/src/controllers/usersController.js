import {
  listStaffForBusiness,
  inviteStaffMember,
  changeStaffMemberRole,
  removeStaffMember,
} from '../services/usersService.js'

// realtimePublisher: closes the live sockets of a staff member whose sessions ended (#147).
export function createUsersController({ realtimePublisher }) {
  async function listUsers(request, response) {
    const users = await listStaffForBusiness({ businessId: request.authenticatedUser.businessId })
    response.status(200).json({ users })
  }

  // invitationLink is present only while no mail provider delivers invitations (see invitationMailService.js).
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

  return { listUsers, createInvitation, updateUserRole, removeUser }
}
