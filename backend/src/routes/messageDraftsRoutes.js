import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import {
  validateDraftIdMiddleware,
  validateSendDraftRevisionMiddleware,
  validateSubmitDraftRevisionMiddleware,
} from '../middleware/validateMessageDraftMiddleware.js'

// Mounted at /api/drafts in app.js. Every endpoint needs a staff session. Creating and listing drafts lives
// under /api/conversations/:id/drafts (conversationsRoutes.js); both share one controller.
//
// approve and send-unreviewed are idempotent by revision: the revision id is the idempotency key, and the
// database allows one message per revision (I-H6). A repeat returns the first message with 200. An
// Idempotency-Key header may be sent; the revision already gives the same guarantee, so it is not stored.
export function createMessageDraftsRoutes({ controller }) {
  const messageDraftsRoutes = Router()

  messageDraftsRoutes.use(requireSessionMiddleware)

  messageDraftsRoutes.get('/:draftId', validateDraftIdMiddleware, controller.getDraft)
  messageDraftsRoutes.post(
    '/:draftId/revisions',
    validateDraftIdMiddleware,
    validateSubmitDraftRevisionMiddleware,
    controller.submitRevision,
  )
  messageDraftsRoutes.post(
    '/:draftId/approve',
    validateDraftIdMiddleware,
    validateSendDraftRevisionMiddleware,
    controller.approve,
  )
  messageDraftsRoutes.post(
    '/:draftId/send-unreviewed',
    validateDraftIdMiddleware,
    validateSendDraftRevisionMiddleware,
    controller.sendUnreviewed,
  )
  messageDraftsRoutes.post('/:draftId/discard', validateDraftIdMiddleware, controller.discard)

  return messageDraftsRoutes
}
