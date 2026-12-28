import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { validateConversationIdMiddleware } from '../middleware/validateConversationIdMiddleware.js'
import { validateCreateConversationMiddleware } from '../middleware/validateCreateConversationMiddleware.js'
import { validateListConversationsMiddleware } from '../middleware/validateListConversationsMiddleware.js'
import { validateUpdateConversationMiddleware } from '../middleware/validateUpdateConversationMiddleware.js'
import { validateListEventsMiddleware } from '../middleware/validateListEventsMiddleware.js'
import { validateListMessagesMiddleware } from '../middleware/validateListMessagesMiddleware.js'
import { validateConversationMessagesQueryMiddleware } from '../middleware/validateMessagesAfterSequenceMiddleware.js'
import { validateMarkReadMiddleware } from '../middleware/validateMarkReadMiddleware.js'
import { validatePostMessageMiddleware } from '../middleware/validatePostMessageMiddleware.js'
import { validateSetConversationLabelsMiddleware } from '../middleware/validateSetConversationLabelsMiddleware.js'
import {
  validateCreateDraftMiddleware,
  validateListDraftsMiddleware,
} from '../middleware/validateMessageDraftMiddleware.js'
import { validateCreateActionRequestMiddleware } from '../middleware/validateActionRequestMiddleware.js'
import { validateInternalNoteMiddleware } from '../middleware/validateInternalNoteMiddleware.js'
import { rateLimit, RATE_LIMIT_RULES } from '../rateLimiting/rateLimitMiddleware.js'
import { createConversationsController } from '../controllers/conversationsController.js'
import { createInternalNotesController } from '../controllers/internalNotesController.js'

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
    validateConversationIdMiddleware,
    validateMarkReadMiddleware,
    controller.markConversationRead,
  )
  conversationsRoutes.get('/:conversationId', validateConversationIdMiddleware, controller.getConversation)
  conversationsRoutes.get(
    '/:conversationId/orders',
    rateLimit(RATE_LIMIT_RULES.shopOrders),
    validateConversationIdMiddleware,
    controller.getConversationOrders,
  )
  conversationsRoutes.patch(
    '/:conversationId',
    validateConversationIdMiddleware,
    validateUpdateConversationMiddleware,
    controller.updateConversation,
  )
  // Mode commands (#43). Who may hand back is a business setting (Q8), checked by the service.
  conversationsRoutes.post('/:conversationId/takeover', validateConversationIdMiddleware, controller.takeOverConversation)
  conversationsRoutes.post('/:conversationId/hand-to-ai', validateConversationIdMiddleware, controller.handConversationToAi)
  conversationsRoutes.get(
    '/:conversationId/events',
    validateConversationIdMiddleware,
    validateListEventsMiddleware,
    controller.listConversationEvents,
  )
  conversationsRoutes.get(
    '/:conversationId/messages',
    validateConversationIdMiddleware,
    validateConversationMessagesQueryMiddleware,
    controller.listConversationMessages,
  )
  // Internal notes (#221): staff only, never shown to the customer or sent to the AI.
  conversationsRoutes.post(
    '/:conversationId/notes',
    validateConversationIdMiddleware,
    validateInternalNoteMiddleware,
    internalNotesController.createNote,
  )
  conversationsRoutes.get(
    '/:conversationId/notes',
    validateConversationIdMiddleware,
    validateListMessagesMiddleware,
    internalNotesController.listNotes,
  )
  // Asks for a refund or the like (#236). An owner or admin decides about it under /api/action-requests.
  conversationsRoutes.post(
    '/:conversationId/action-requests',
    validateConversationIdMiddleware,
    validateCreateActionRequestMiddleware,
    actionRequestsController.createRequest,
  )
  conversationsRoutes.put(
    '/:conversationId/labels',
    validateConversationIdMiddleware,
    validateSetConversationLabelsMiddleware,
    controller.setConversationLabels,
  )
  // Answers 409 in every mode: staff replies go through drafts (#42, #149). Kept so an old client gets a clear
  // answer instead of a 404.
  conversationsRoutes.post(
    '/:conversationId/messages',
    validateConversationIdMiddleware,
    validatePostMessageMiddleware,
    controller.postConversationMessage,
  )
  conversationsRoutes.post(
    '/:conversationId/drafts',
    validateConversationIdMiddleware,
    validateCreateDraftMiddleware,
    draftsController.createDraft,
  )
  conversationsRoutes.get(
    '/:conversationId/drafts',
    validateConversationIdMiddleware,
    validateListDraftsMiddleware,
    draftsController.listConversationDrafts,
  )

  return conversationsRoutes
}
