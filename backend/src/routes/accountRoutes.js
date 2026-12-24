import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { validateUuidParamMiddleware } from '../middleware/validateUuidParamMiddleware.js'
import {
  validateUpdateNameMiddleware,
  validateEmailChangeMiddleware,
  validateChangePasswordMiddleware,
} from '../middleware/validateAccountMiddleware.js'
import { rateLimit, RATE_LIMIT_RULES } from '../rateLimiting/rateLimitMiddleware.js'
import {
  getAccountHandler,
  updateNameHandler,
  requestEmailChangeHandler,
  cancelEmailChangeHandler,
  createChangePasswordHandler,
  listSessionsHandler,
  createEndSessionHandler,
  createEndOtherSessionsHandler,
} from '../controllers/accountController.js'

const SESSION_NOT_FOUND_MESSAGE = 'Session not found. It may have ended already.'

// Mounted at /api/account in app.js (#206). Every staff member manages their own account, whatever their role.
// The change-of-email link is confirmed on the public /api/authentication/confirm-email-change route.
export function createAccountRoutes({ realtimePublisher }) {
  const accountRoutes = Router()
  accountRoutes.use(requireSessionMiddleware)

  accountRoutes.get('/', getAccountHandler)
  accountRoutes.patch('/', validateUpdateNameMiddleware, updateNameHandler)
  // Rate limits run before validation and before any password check (#145).
  accountRoutes.post(
    '/email-change',
    rateLimit(RATE_LIMIT_RULES.requestEmailChange),
    validateEmailChangeMiddleware,
    requestEmailChangeHandler,
  )
  accountRoutes.delete('/email-change', cancelEmailChangeHandler)
  accountRoutes.post(
    '/password',
    rateLimit(RATE_LIMIT_RULES.changePassword),
    validateChangePasswordMiddleware,
    createChangePasswordHandler({ realtimePublisher }),
  )
  accountRoutes.get('/sessions', listSessionsHandler)
  accountRoutes.delete('/sessions', createEndOtherSessionsHandler({ realtimePublisher }))
  accountRoutes.delete(
    '/sessions/:sessionId',
    validateUuidParamMiddleware('sessionId', SESSION_NOT_FOUND_MESSAGE),
    createEndSessionHandler({ realtimePublisher }),
  )
  return accountRoutes
}
