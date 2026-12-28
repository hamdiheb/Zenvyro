import { Router } from 'express'
import {
  getPublicConversation,
  getPublicConversations,
  getPublicCustomer,
  getPublicCustomers,
  getPublicMessages,
} from '../controllers/publicApiController.js'
import { requireApiKeyMiddleware, requireScopeMiddleware } from '../middleware/requireApiKeyMiddleware.js'
import { validateConversationIdMiddleware } from '../middleware/validateConversationIdMiddleware.js'
import { validateCustomerIdMiddleware } from '../middleware/validateDataRequestMiddleware.js'
import { validateListConversationsMiddleware } from '../middleware/validateListConversationsMiddleware.js'
import { validateListCustomersMiddleware } from '../middleware/validateListCustomersMiddleware.js'
import { validateListMessagesMiddleware } from '../middleware/validateListMessagesMiddleware.js'
import { rateLimit, RATE_LIMIT_RULES } from '../rateLimiting/rateLimitMiddleware.js'

// Mounted at /api/v1 in app.js (#240): the API for the business's own systems, with an API key instead of a session.
export const publicApiRoutes = Router()
const canReadConversations = requireScopeMiddleware('conversations:read')
const canReadCustomers = requireScopeMiddleware('customers:read')

publicApiRoutes.use(rateLimit(RATE_LIMIT_RULES.publicApiWrongKey), requireApiKeyMiddleware, rateLimit(RATE_LIMIT_RULES.publicApi))
publicApiRoutes.get('/conversations', canReadConversations, validateListConversationsMiddleware, getPublicConversations)
publicApiRoutes.get('/conversations/:conversationId', canReadConversations, validateConversationIdMiddleware, getPublicConversation)
publicApiRoutes.get(
  '/conversations/:conversationId/messages',
  canReadConversations,
  validateConversationIdMiddleware,
  validateListMessagesMiddleware,
  getPublicMessages,
)
publicApiRoutes.get('/customers', canReadCustomers, validateListCustomersMiddleware, getPublicCustomers)
publicApiRoutes.get('/customers/:customerId', canReadCustomers, validateCustomerIdMiddleware, getPublicCustomer)
