import { environmentConfig } from '../config/environmentConfig.js'
import {
  signUpBusinessOwner,
  signInUser,
  signInWithCode,
  signOutSession,
  acceptStaffInvitation,
  previewStaffInvitation,
} from '../services/authenticationService.js'
import { requestPasswordReset, resetPassword } from '../services/passwordResetService.js'
import { resendVerificationEmail, verifyEmail } from '../services/emailVerificationService.js'

const SIGN_UP_EMAIL_SENT_MESSAGE = 'Check your email to finish creating your account.'
const FORGOT_PASSWORD_MESSAGE = 'If this email has a Zenvyro account, a reset link is on its way.'

function buildSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: environmentConfig.isCookieSecure,
    path: '/',
    maxAge: environmentConfig.sessionDurationMilliseconds,
  }
}

function setSessionCookie(response, sessionToken) {
  response.cookie(environmentConfig.sessionCookieName, sessionToken, buildSessionCookieOptions())
}

// With email on: 202 and the same message for a new and for a known email (#153). With email off: signed in, 201.
export async function signUp(request, response) {
  const { isEmailSent, user, business, sessionToken } = await signUpBusinessOwner({ ...request.validatedBody, userAgent: request.get('user-agent') })
  if (isEmailSent) {
    response.status(202).json({ message: SIGN_UP_EMAIL_SENT_MESSAGE })
    return
  }
  setSessionCookie(response, sessionToken)
  response.status(201).json({ user, business })
}

// With two-step sign-in on (#162): 200 { needsCode: true, challengeToken } and no cookie yet.
export async function signIn(request, response) {
  const { user, business, sessionToken, challengeToken } = await signInUser({ ...request.validatedBody, userAgent: request.get('user-agent') })
  if (challengeToken) {
    response.status(200).json({ needsCode: true, challengeToken })
    return
  }
  setSessionCookie(response, sessionToken)
  response.status(200).json({ user, business })
}

export async function signInCode(request, response) {
  const { user, business, sessionToken } = await signInWithCode({ ...request.validatedBody, userAgent: request.get('user-agent') })
  setSessionCookie(response, sessionToken)
  response.status(200).json({ user, business })
}

// Public (#207): the workspace, email and role of an invitation, before the person accepts it.
export async function previewInvitation(request, response) {
  const invitation = await previewStaffInvitation(request.validatedBody)
  response.status(200).json({ invitation })
}

// Creates the invited staff member and signs them in, like sign-up does for an owner.
export async function acceptInvitation(request, response) {
  const { user, business, sessionToken } = await acceptStaffInvitation({ ...request.validatedBody, userAgent: request.get('user-agent') })
  setSessionCookie(response, sessionToken)
  response.status(201).json({ user, business })
}

export function getCurrentUser(request, response) {
  response.status(200).json({ user: request.authenticatedUser, business: request.authenticatedBusiness })
}

// Ends this session and closes its live sockets (#147). Other sessions of the same user stay signed in.
export function createSignOutHandler({ realtimePublisher }) {
  return async function signOut(request, response) {
    await signOutSession(request.sessionTokenHash)
    realtimePublisher.publish([{ type: 'session.ended', businessId: request.authenticatedUser.businessId, sessionId: request.sessionId }])
    response.clearCookie(environmentConfig.sessionCookieName, { path: '/' })
    response.status(204).end()
  }
}

// Always 202 with the same message, whether or not the email has an account (#201).
export async function forgotPassword(request, response) {
  await requestPasswordReset(request.validatedBody)
  response.status(202).json({ message: FORGOT_PASSWORD_MESSAGE })
}

// Sets the new password, ends every session of the user and closes their live sockets (#147). The user then
// signs in with the new password; the reset link itself never signs anyone in.
export function createResetPasswordHandler({ realtimePublisher }) {
  return async function resetPasswordHandler(request, response) {
    const { businessId, userId } = await resetPassword(request.validatedBody)
    realtimePublisher.publish([{ type: 'user.sessions_ended', businessId, userId }])
    response.clearCookie(environmentConfig.sessionCookieName, { path: '/' })
    response.status(204).end()
  }
}

// Public (#205): the token in the link is the credential, so it works in any browser. Returns { emailVerifiedAt }.
export async function confirmEmail(request, response) {
  const { emailVerifiedAt } = await verifyEmail({ token: request.validatedBody.token })
  response.status(200).json({ emailVerifiedAt })
}

// Sends a new verify link to the signed-in user (#205).
export async function sendVerificationEmail(request, response) {
  await resendVerificationEmail({
    businessId: request.authenticatedUser.businessId,
    userId: request.authenticatedUser.id,
  })
  response.status(202).json({ message: 'A new confirmation link is on its way.' })
}
