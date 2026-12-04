import {
  approveDraftRevision,
  createDraftForConversation,
  discardDraft,
  getDraftForBusiness,
  listOpenDraftsForConversation,
  sendDraftRevisionUnreviewed,
  submitDraftRevision,
} from '../services/messageDraftsService.js'

// Copilot drafts (#42). Every handler scopes to the signed-in user's business; the services check who may act.
export function createMessageDraftsController({ realtimePublisher }) {
  function signedInUser(request) {
    return { id: request.authenticatedUser.id, role: request.authenticatedUser.role }
  }

  // approve and send-unreviewed: 201 when the message was sent now, 200 when this revision was already sent.
  function respondWithSentMessage(response, { message, draft, replayed }) {
    response.status(replayed ? 200 : 201).json({ message, draft })
  }

  return {
    async createDraft(request, response) {
      const draft = await createDraftForConversation({
        businessId: request.authenticatedUser.businessId,
        user: signedInUser(request),
        conversationId: request.params.conversationId,
        body: request.validatedBody.body,
        realtimePublisher,
      })
      // 202: saved, the review runs in the background. The result arrives as draft:review_* or via GET.
      response.status(202).json({ draft })
    },

    async listConversationDrafts(request, response) {
      const drafts = await listOpenDraftsForConversation({
        businessId: request.authenticatedUser.businessId,
        user: signedInUser(request),
        conversationId: request.params.conversationId,
        isMineOnly: request.validatedQuery.isMineOnly,
      })
      response.status(200).json({ drafts })
    },

    async getDraft(request, response) {
      const draft = await getDraftForBusiness({
        businessId: request.authenticatedUser.businessId,
        user: signedInUser(request),
        draftId: request.params.draftId,
      })
      response.status(200).json({ draft })
    },

    async submitRevision(request, response) {
      const draft = await submitDraftRevision({
        businessId: request.authenticatedUser.businessId,
        user: signedInUser(request),
        draftId: request.params.draftId,
        body: request.validatedBody.body,
        baseRevisionId: request.validatedBody.baseRevisionId,
        realtimePublisher,
      })
      response.status(202).json({ draft })
    },

    async approve(request, response) {
      respondWithSentMessage(
        response,
        await approveDraftRevision({
          businessId: request.authenticatedUser.businessId,
          user: signedInUser(request),
          draftId: request.params.draftId,
          revisionId: request.validatedBody.revisionId,
          realtimePublisher,
        }),
      )
    },

    async sendUnreviewed(request, response) {
      respondWithSentMessage(
        response,
        await sendDraftRevisionUnreviewed({
          businessId: request.authenticatedUser.businessId,
          user: signedInUser(request),
          draftId: request.params.draftId,
          revisionId: request.validatedBody.revisionId,
          realtimePublisher,
        }),
      )
    },

    async discard(request, response) {
      const draft = await discardDraft({
        businessId: request.authenticatedUser.businessId,
        user: signedInUser(request),
        draftId: request.params.draftId,
        realtimePublisher,
      })
      response.status(200).json({ draft })
    },
  }
}
