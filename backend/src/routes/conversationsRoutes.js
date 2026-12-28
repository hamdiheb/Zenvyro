import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { validateCreateConversationMiddleware } from '../middleware/validateCreateConversationMiddleware.js'
import { validateListConversationsMiddleware } from '../middleware/validateListConversationsMiddleware.js'
import { validateUpdateConversationMiddleware } from '../middleware/validateUpdateConversationMiddleware.js'
import { validateConversationMessagesQueryMiddleware } from '../middleware/validateMessagesAfterSequenceMiddleware.js'
import {
  validateCreateDraftMiddleware,
  validateListDraftsMiddleware,
} from '../middleware/validateMessageDraftMiddleware.js'
import { rateLimit, RATE_LIMIT_RULES } from '../rateLimiting/rateLimitMiddleware.js'
import { createConversationsController } from '../controllers/conversationsController.js'
import { createInternalNotesController } from '../controllers/internalNotesController.js'
import { validate } from '../validation/validate.js'
import { createActionRequestBody } from '../validation/actionRequestSchemas.js'
import {
  internalNoteBody,
  listEventsQuery,
  listMessagesQuery,
  markReadBody,
  postMessageBody,
  setConversationLabelsBody,
} from '../validation/inboxSchemas.js'
import { validateUuidParamMiddleware } from '../middleware/validateUuidParamMiddleware.js'

const validateConversationId = validateUuidParamMiddleware('conversationId', 'Conversation not found.')

// Mounted at /api/conversations in app.js. Every endpoint needs a staff session.
// The app passes in the realtime publisher, so tests and the server can each choose their own.
// draftsController serves the Copilot draft endpoints under a conversation (#42).
export function createConversationsRoutes({ realtimePublisher, draftsController, actionRequestsController }) {
  const conversationsRoutes = Router()
  const controller = createConversationsController({ realtimePublisher })
  const internalNotesController = createInternalNotesController({ realtimePublisher })

  conversationsRoutes.use(requireSessionMiddleware)

  conversationsRoutes.post('/', validateCreateConversationMiddleware, controller.createConversation)
  conversationsRoutes.get('/', validateListConversationsMiddleware, controller.listConversations)
  // Before /:conversationId, which would read "counts" and "unread" as an id.
  conversationsRoutes.get('/counts', controller.countConversations)
  // Unread customer messages of the signed-in person (#224).
  conversationsRoutes.get('/unread', controller.countUnreadMessages)
  conversationsRoutes.put(
    '/:conversationId/read',
    validateConversationId,
    validate({ body: markReadBody }),
    controller.markConversationRead,
  )
  conversationsRoutes.get('/:conversationId', validateConversationId, controller.getConversation)
  conversationsRoutes.get(
    '/:conversationId/orders',
    rateLimit(RATE_LIMIT_RULES.shopOrders),
    validateConversationId,
    controller.getConversationOrders,
  )
  conversationsRoutes.patch(
    '/:conversationId',
    validateConversationId,
    validateUpdateConversationMiddleware,
    controller.updateConversation,
  )
  // Mode commands (#43). Who may hand back is a business setting (Q8), checked by the service.
  conversationsRoutes.post('/:conversationId/takeover', validateConversationId, controller.takeOverConversation)
  conversationsRoutes.post('/:conversationId/hand-to-ai', validateConversationId, controller.handConversationToAi)
  conversationsRoutes.get(
    '/:conversationId/events',
    validateConversationId,
    validate({ query: listEventsQuery }),
    controller.listConversationEvents,
  )
  conversationsRoutes.get(
    '/:conversationId/messages',
    validateConversationId,
    validateConversationMessagesQueryMiddleware,
    controller.listConversationMessages,
  )
  // Internal notes (#221): staff only, never shown to the customer or sent to the AI.
  conversationsRoutes.post(
    '/:conversationId/notes',
    validateConversationId,
    validate({ body: internalNoteBody }),
    internalNotesController.createNote,
  )
  conversationsRoutes.get(
    '/:conversationId/notes',
    validateConversationId,
    validate({ query: listMessagesQuery }),
    internalNotesController.listNotes,
  )
  // Asks for a refund or the like (#236). An owner or admin decides about it under /api/action-requests.
  conversationsRoutes.post(
    '/:conversationId/action-requests',
    validateConversationId,
    validate({ body: createActionRequestBody }),
    actionRequestsController.createRequest,
  )
  conversationsRoutes.put(
    '/:conversationId/labels',
    validateConversationId,
    validate({ body: setConversationLabelsBody }),
    controller.setConversationLabels,
  )
  // Answers 409 in every mode: staff replies go through drafts (#42, #149). Kept so an old client gets a clear
  // answer instead of a 404.
  conversationsRoutes.post(
    '/:conversationId/messages',
    validateConversationId,
    validate({ body: postMessageBody }),
    controller.postConversationMessage,
  )
  conversationsRoutes.post(
    '/:conversationId/drafts',
    validateConversationId,
    validateCreateDraftMiddleware,
    draftsController.createDraft,
  )
  conversationsRoutes.get(
    '/:conversationId/drafts',
    validateConversationId,
    validateListDraftsMiddleware,
    draftsController.listConversationDrafts,
  )

  return conversationsRoutes
}
