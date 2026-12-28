import {
  createActionRequest,
  decideOnActionRequest,
  listActionRequests,
  markActionRequestDone,
} from '../services/actionRequestsService.js'

// Action requests (#236). The person is always the signed-in one, never taken from the request.
export function createActionRequestsController({ realtimePublisher }) {
  const readContext = (request) => ({
    businessId: request.authenticatedUser.businessId,
    user: request.authenticatedUser,
    realtimePublisher,
  })

  const decide = (decision) => async (request, response) => {
    const actionRequest = await decideOnActionRequest({
      ...readContext(request),
      actionRequestId: request.params.actionRequestId,
      decision,
      note: request.validatedBody.note,
    })
    response.status(200).json({ actionRequest })
  }

  return {
    async createRequest(request, response) {
      const actionRequest = await createActionRequest({
        ...readContext(request),
        conversationId: request.params.conversationId,
        ...request.validatedBody,
      })
      response.status(201).json({ actionRequest })
    },

    async listRequests(request, response) {
      const page = await listActionRequests({ businessId: request.authenticatedUser.businessId, filters: request.validatedQuery })
      response.status(200).json(page)
    },

    approveRequest: decide('approved'),
    rejectRequest: decide('rejected'),

    async completeRequest(request, response) {
      const actionRequest = await markActionRequestDone({
        ...readContext(request),
        actionRequestId: request.params.actionRequestId,
      })
      response.status(200).json({ actionRequest })
    },
  }
}
