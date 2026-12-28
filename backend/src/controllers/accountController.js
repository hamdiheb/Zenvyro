import {
  getAccount,
  updateName,
  getNotificationSettings,
  changeNotificationSettings,
  requestEmailChange,
  cancelEmailChange,
  confirmEmailChange,
  changePassword,
  startTwoStep,
  turnOffTwoStep,
  createNewRecoveryCodes,
  listSessions,
  endSession,
  endOtherSessions,
} from '../services/accountService.js'
import { confirmTwoStepSetup } from '../services/twoStepService.js'

// Account settings (#206): everything here acts on the signed-in person only, whatever their role.

function readIdentity(request) {
  return {
    businessId: request.authenticatedUser.businessId,
    userId: request.authenticatedUser.id,
    currentSessionId: request.sessionId,
  }
}

// Closes the live sockets of sessions that just ended (#147).
function publishEndedSessions(realtimePublisher, businessId, sessionIds) {
  if (sessionIds.length === 0) {
    return
  }
  realtimePublisher.publish(sessionIds.map((sessionId) => ({ type: 'session.ended', businessId, sessionId })))
}

export async function getAccountHandler(request, response) {
  const { businessId, userId } = readIdentity(request)
  const { pendingEmail, twoStep } = await getAccount({ businessId, userId })
  response.status(200).json({ user: request.authenticatedUser, pendingEmail, twoStep })
}

export async function updateNameHandler(request, response) {
  const { businessId, userId } = readIdentity(request)
  const user = await updateName({ businessId, userId, name: request.validatedBody.name })
  response.status(200).json({ user })
}

export async function getNotificationSettingsHandler(request, response) {
  const { businessId, userId } = readIdentity(request)
  response.status(200).json({ notifications: await getNotificationSettings({ businessId, userId }) })
}

export async function updateNotificationSettingsHandler(request, response) {
  const { businessId, userId } = readIdentity(request)
  const notifications = await changeNotificationSettings({ businessId, userId, changes: request.validatedBody })
  response.status(200).json({ notifications })
}

// 202 when a link went to the new address; 200 with the updated user when the change was made at once.
export async function requestEmailChangeHandler(request, response) {
  const { businessId, userId } = readIdentity(request)
  const { user, isPending } = await requestEmailChange({ businessId, userId, ...request.validatedBody })
  if (isPending) {
    response.status(202).json({
      pendingEmail: { email: request.validatedBody.newEmail },
      message: 'Check the new inbox: your email changes once you open the link we sent there.',
    })
    return
  }
  response.status(200).json({ user })
}

export async function cancelEmailChangeHandler(request, response) {
  const { businessId, userId } = readIdentity(request)
  await cancelEmailChange({ businessId, userId })
  response.status(204).end()
}

// Public: the token in the link is the credential, so it works in any browser.
export async function confirmEmailChangeHandler(request, response) {
  const { user } = await confirmEmailChange({ token: request.validatedBody.token })
  response.status(200).json({ email: user.email })
}

export function createChangePasswordHandler({ realtimePublisher }) {
  return async function changePasswordHandler(request, response) {
    const identity = readIdentity(request)
    const endedSessionIds = await changePassword({ ...identity, ...request.validatedBody })
    publishEndedSessions(realtimePublisher, identity.businessId, endedSessionIds)
    response.status(200).json({ endedSessionCount: endedSessionIds.length })
  }
}

// Two-step sign-in (#162). The secret and the recovery codes are shown once and never sent again.
export async function startTwoStepHandler(request, response) {
  const { businessId, userId } = readIdentity(request)
  const setup = await startTwoStep({ businessId, userId, email: request.authenticatedUser.email, password: request.validatedBody.password })
  response.status(200).set('Cache-Control', 'no-store').json(setup)
}

export function createConfirmTwoStepHandler({ realtimePublisher }) {
  return async function confirmTwoStepHandler(request, response) {
    const identity = readIdentity(request)
    const { recoveryCodes, endedSessionIds } = await confirmTwoStepSetup({ ...identity, code: request.validatedBody.code })
    publishEndedSessions(realtimePublisher, identity.businessId, endedSessionIds)
    response.status(200).set('Cache-Control', 'no-store').json({ recoveryCodes })
  }
}

export async function renewRecoveryCodesHandler(request, response) {
  const { businessId, userId } = readIdentity(request)
  const recoveryCodes = await createNewRecoveryCodes({ businessId, userId, password: request.validatedBody.password })
  response.status(200).set('Cache-Control', 'no-store').json({ recoveryCodes })
}

export async function turnOffTwoStepHandler(request, response) {
  const { businessId, userId } = readIdentity(request)
  await turnOffTwoStep({ businessId, userId, password: request.validatedBody.password })
  response.status(204).end()
}

export async function listSessionsHandler(request, response) {
  const { userId, currentSessionId } = readIdentity(request)
  const sessions = await listSessions({ userId, currentSessionId })
  response.status(200).json({ sessions })
}

export function createEndSessionHandler({ realtimePublisher }) {
  return async function endSessionHandler(request, response) {
    const { businessId, userId, currentSessionId } = readIdentity(request)
    const { sessionId } = request.params
    await endSession({ userId, currentSessionId, sessionId })
    publishEndedSessions(realtimePublisher, businessId, [sessionId])
    response.status(204).end()
  }
}

export function createEndOtherSessionsHandler({ realtimePublisher }) {
  return async function endOtherSessionsHandler(request, response) {
    const { businessId, userId, currentSessionId } = readIdentity(request)
    const endedSessionIds = await endOtherSessions({ userId, currentSessionId })
    publishEndedSessions(realtimePublisher, businessId, endedSessionIds)
    response.status(200).json({ endedSessionCount: endedSessionIds.length })
  }
}
