import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { validateUuidParamMiddleware } from '../middleware/validateUuidParamMiddleware.js'
import {
  validateUpdateNameMiddleware,
  validateEmailChangeMiddleware,
  validateChangePasswordMiddleware,
  validateCurrentPasswordMiddleware,
  validateTwoStepCodeMiddleware,
} from '../middleware/validateAccountMiddleware.js'
import { rateLimit, RATE_LIMIT_RULES } from '../rateLimiting/rateLimitMiddleware.js'
import {
  getAccountHandler,
  updateNameHandler,
  getNotificationSettingsHandler,
  updateNotificationSettingsHandler,
  requestEmailChangeHandler,
  cancelEmailChangeHandler,
  createChangePasswordHandler,
  startTwoStepHandler,
  createConfirmTwoStepHandler,
  renewRecoveryCodesHandler,
  turnOffTwoStepHandler,
  listSessionsHandler,
  createEndSessionHandler,
  createEndOtherSessionsHandler,
} from '../controllers/accountController.js'
import { validate } from '../validation/validate.js'
import { notificationSettingsBody } from '../validation/workspaceSchemas.js'

const SESSION_NOT_FOUND_MESSAGE = 'Session not found. It may have ended already.'

// Mounted at /api/account in app.js (#206). Every staff member manages their own account, whatever their role.
// The change-of-email link is confirmed on the public /api/authentication/confirm-email-change route.
export function createAccountRoutes({ realtimePublisher }) {
  const accountRoutes = Router()
  accountRoutes.use(requireSessionMiddleware)

  accountRoutes.get('/', getAccountHandler)
  accountRoutes.patch('/', validateUpdateNameMiddleware, updateNameHandler)
  accountRoutes.get('/notifications', getNotificationSettingsHandler)
  accountRoutes.patch('/notifications', validate({ body: notificationSettingsBody }), updateNotificationSettingsHandler)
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
  // Two-step sign-in (#162). Wrong passwords count towards the same limit as on a password change.
  const checkPassword = [rateLimit(RATE_LIMIT_RULES.changePassword), validateCurrentPasswordMiddleware]
  accountRoutes.post('/two-step/setup', checkPassword, startTwoStepHandler)
  accountRoutes.post('/two-step/confirm', validateTwoStepCodeMiddleware, createConfirmTwoStepHandler({ realtimePublisher }))
  accountRoutes.post('/two-step/recovery-codes', checkPassword, renewRecoveryCodesHandler)
  accountRoutes.post('/two-step/turn-off', checkPassword, turnOffTwoStepHandler)
  accountRoutes.get('/sessions', listSessionsHandler)
  accountRoutes.delete('/sessions', createEndOtherSessionsHandler({ realtimePublisher }))
  accountRoutes.delete(
    '/sessions/:sessionId',
    validateUuidParamMiddleware('sessionId', SESSION_NOT_FOUND_MESSAGE),
    createEndSessionHandler({ realtimePublisher }),
  )
  return accountRoutes
}
