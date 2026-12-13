import { Router } from 'express'
import { validateSignUpMiddleware } from '../middleware/validateSignUpMiddleware.js'
import { validateSignInMiddleware } from '../middleware/validateSignInMiddleware.js'
import { validateAcceptInvitationMiddleware } from '../middleware/validateAcceptInvitationMiddleware.js'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { rateLimit, RATE_LIMIT_RULES } from '../rateLimiting/rateLimitMiddleware.js'
import {
  signUp,
  signIn,
  acceptInvitation,
  getCurrentUser,
  signOut,
} from '../controllers/authenticationController.js'

// Mounted at /api/authentication in app.js.
export const authenticationRoutes = Router()

// Rate limits run before validation and before any password hashing (#145).
authenticationRoutes.post('/sign-up', rateLimit(RATE_LIMIT_RULES.signUp), validateSignUpMiddleware, signUp)
authenticationRoutes.post('/sign-in', rateLimit(RATE_LIMIT_RULES.signIn), validateSignInMiddleware, signIn)
// Public: the invitation token is the credential.
authenticationRoutes.post(
  '/accept-invitation',
  rateLimit(RATE_LIMIT_RULES.acceptInvitation),
  validateAcceptInvitationMiddleware,
  acceptInvitation,
)
authenticationRoutes.get('/me', requireSessionMiddleware, getCurrentUser)
authenticationRoutes.post('/sign-out', requireSessionMiddleware, signOut)
