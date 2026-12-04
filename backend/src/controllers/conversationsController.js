import {
  createConversationForBusiness,
  listConversationsForBusiness,
  getConversationForBusiness,
  updateConversationForBusiness,
  listMessagesForConversation,
  postStaffMessageToConversation,
  replaceConversationLabelsForBusiness,
} from '../services/conversationsService.js'

// The publisher is passed to the services, which publish after their commit. Controllers never publish.
// Every handler scopes to the signed-in user's business. The conversation id comes from the URL.
export function createConversationsController({ realtimePublisher }) {
  return {
    async createConversation(request, response) {
      const conversation = await createConversationForBusiness({
        businessId: request.authenticatedUser.businessId,
        staffUserId: request.authenticatedUser.id,
        input: request.validatedBody,
        realtimePublisher,
      })
      response.status(201).json({ conversation })
    },

    async listConversations(request, response) {
      const page = await listConversationsForBusiness({
        businessId: request.authenticatedUser.businessId,
        staffUserId: request.authenticatedUser.id,
        filters: request.validatedQuery,
      })
      response.status(200).json(page)
    },

    async getConversation(request, response) {
      const conversation = await getConversationForBusiness({
        businessId: request.authenticatedUser.businessId,
        conversationId: request.params.conversationId,
      })
      response.status(200).json({ conversation })
    },

    async updateConversation(request, response) {
      const conversation = await updateConversationForBusiness({
        businessId: request.authenticatedUser.businessId,
        conversationId: request.params.conversationId,
        changes: request.validatedBody,
        realtimePublisher,
      })
      response.status(200).json({ conversation })
    },

    async setConversationLabels(request, response) {
      const conversation = await replaceConversationLabelsForBusiness({
        businessId: request.authenticatedUser.businessId,
        conversationId: request.params.conversationId,
        labelIds: request.validatedBody.labelIds,
        realtimePublisher,
      })
      response.status(200).json({ conversation })
    },

    async listConversationMessages(request, response) {
      const page = await listMessagesForConversation({
        businessId: request.authenticatedUser.businessId,
        conversationId: request.params.conversationId,
        filters: request.validatedQuery,
      })
      response.status(200).json(page)
    },

    async postConversationMessage(request, response) {
      const { message, replayed } = await postStaffMessageToConversation({
        businessId: request.authenticatedUser.businessId,
        staffUserId: request.authenticatedUser.id,
        conversationId: request.params.conversationId,
        body: request.validatedBody.body,
        clientMessageId: request.validatedBody.clientMessageId,
        realtimePublisher,
      })
      // 200 for a retry that found the message already saved, 201 when it was created now.
      response.status(replayed ? 200 : 201).json({ message })
    },
  }
}
