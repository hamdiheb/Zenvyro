import { Router } from 'express'
import { validateSignUpMiddleware } from '../middleware/validateSignUpMiddleware.js'
import { validateSignInCodeMiddleware, validateSignInMiddleware } from '../middleware/validateSignInMiddleware.js'
import {
  validateAcceptInvitationMiddleware,
  validateInvitationTokenMiddleware,
} from '../middleware/validateAcceptInvitationMiddleware.js'
import {
  validateForgotPasswordMiddleware,
  validateResetPasswordMiddleware,
  validateVerifyEmailMiddleware,
} from '../middleware/validatePasswordResetMiddleware.js'
import { validateEmailChangeTokenMiddleware } from '../middleware/validateAccountMiddleware.js'
import { confirmEmailChangeHandler } from '../controllers/accountController.js'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { rateLimit, RATE_LIMIT_RULES } from '../rateLimiting/rateLimitMiddleware.js'
import {
  signUp,
  signIn,
  signInCode,
  acceptInvitation,
  previewInvitation,
  getCurrentUser,
  createSignOutHandler,
  forgotPassword,
  createResetPasswordHandler,
  confirmEmail,
  sendVerificationEmail,
} from '../controllers/authenticationController.js'

// Mounted at /api/authentication in app.js. realtimePublisher closes a signed-out session's sockets (#147).
export function createAuthenticationRoutes({ realtimePublisher }) {
  const authenticationRoutes = Router()

  // Rate limits run before validation and before any password hashing (#145).
  authenticationRoutes.post('/sign-up', rateLimit(RATE_LIMIT_RULES.signUp), validateSignUpMiddleware, signUp)
  authenticationRoutes.post('/sign-in', rateLimit(RATE_LIMIT_RULES.signIn), validateSignInMiddleware, signIn)
  // The second step (#162). The service also counts the tries per person.
  authenticationRoutes.post('/sign-in/code', rateLimit(RATE_LIMIT_RULES.signInCode), validateSignInCodeMiddleware, signInCode)
  // Public: the invitation token is the credential.
  authenticationRoutes.post(
    '/accept-invitation',
    rateLimit(RATE_LIMIT_RULES.acceptInvitation),
    validateAcceptInvitationMiddleware,
    acceptInvitation,
  )
  authenticationRoutes.post(
    '/invitation-preview',
    rateLimit(RATE_LIMIT_RULES.previewInvitation),
    validateInvitationTokenMiddleware,
    previewInvitation,
  )
  // Public (#201). Forgot always answers 202; the reset token is the credential for reset.
  authenticationRoutes.post(
    '/forgot-password',
    rateLimit(RATE_LIMIT_RULES.forgotPassword),
    validateForgotPasswordMiddleware,
    forgotPassword,
  )
  authenticationRoutes.post(
    '/reset-password',
    rateLimit(RATE_LIMIT_RULES.resetPassword),
    validateResetPasswordMiddleware,
    createResetPasswordHandler({ realtimePublisher }),
  )
  // Email verification (#205): the link's token confirms; a signed-in user can ask for a new link.
  authenticationRoutes.post('/verify-email', rateLimit(RATE_LIMIT_RULES.verifyEmail), validateVerifyEmailMiddleware, confirmEmail)
  authenticationRoutes.post(
    '/verification-email',
    requireSessionMiddleware,
    rateLimit(RATE_LIMIT_RULES.resendVerificationEmail),
    sendVerificationEmail,
  )
  // Change of email (#206): the link's token confirms, so it works in any browser.
  authenticationRoutes.post(
    '/confirm-email-change',
    rateLimit(RATE_LIMIT_RULES.confirmEmailChange),
    validateEmailChangeTokenMiddleware,
    confirmEmailChangeHandler,
  )
  authenticationRoutes.get('/me', requireSessionMiddleware, getCurrentUser)
  authenticationRoutes.post('/sign-out', requireSessionMiddleware, createSignOutHandler({ realtimePublisher }))
  return authenticationRoutes
}
