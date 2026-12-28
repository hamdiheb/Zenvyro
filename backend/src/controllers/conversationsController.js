import {
  createConversationForBusiness,
  listConversationsForBusiness,
  countConversationsForBusiness,
  getRatingSummary,
  getConversationForBusiness,
  updateConversationForBusiness,
  takeOverConversationForBusiness,
  handConversationToAiForBusiness,
  listConversationEventsForBusiness,
  listMessagesForConversation,
  postStaffMessageToConversation,
  replaceConversationLabelsForBusiness,
} from '../services/conversationsService.js'
import { readStaffOrders } from '../services/ecommerceService.js'
import { getUnreadCounts, markConversationRead } from '../services/conversationReadsService.js'

// The publisher is passed to the services, which publish after their commit. Controllers never publish.
// Every handler scopes to the signed-in user's business. The conversation id comes from the URL.
export function createConversationsController({ realtimePublisher }) {
  return {
    async createConversation(request, response) {
      const conversation = await createConversationForBusiness({
        businessId: request.authenticatedUser.businessId,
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

    async countConversations(request, response) {
      const { businessId } = request.authenticatedUser
      const [counts, rating] = await Promise.all([countConversationsForBusiness({ businessId }), getRatingSummary({ businessId })])
      response.status(200).json({ counts, rating })
    },

    async countUnreadMessages(request, response) {
      const { businessId, id: userId } = request.authenticatedUser
      response.status(200).json({ unreadCounts: await getUnreadCounts({ businessId, userId }) })
    },

    async markConversationRead(request, response) {
      const { businessId, id: userId } = request.authenticatedUser
      await markConversationRead({
        businessId,
        userId,
        conversationId: request.params.conversationId,
        lastReadSequence: request.validatedBody.lastReadSequence,
        realtimePublisher,
      })
      response.status(204).end()
    },

    async getConversation(request, response) {
      const conversation = await getConversationForBusiness({
        businessId: request.authenticatedUser.businessId,
        conversationId: request.params.conversationId,
      })
      response.status(200).json({ conversation })
    },

    // The shop orders of the conversation's verified customer (#218).
    async getConversationOrders(request, response) {
      const orders = await readStaffOrders({
        businessId: request.authenticatedUser.businessId,
        conversationId: request.params.conversationId,
      })
      response.status(200).json({ orders })
    },

    async updateConversation(request, response) {
      const conversation = await updateConversationForBusiness({
        businessId: request.authenticatedUser.businessId,
        user: request.authenticatedUser,
        conversationId: request.params.conversationId,
        changes: request.validatedBody,
        realtimePublisher,
      })
      response.status(200).json({ conversation })
    },

    // POST /:conversationId/takeover and /hand-to-ai (#43). Both answer with the conversation as it is now.
    async takeOverConversation(request, response) {
      const conversation = await takeOverConversationForBusiness({
        businessId: request.authenticatedUser.businessId,
        user: request.authenticatedUser,
        conversationId: request.params.conversationId,
        realtimePublisher,
      })
      response.status(200).json({ conversation })
    },

    async handConversationToAi(request, response) {
      const conversation = await handConversationToAiForBusiness({
        businessId: request.authenticatedUser.businessId,
        user: request.authenticatedUser,
        conversationId: request.params.conversationId,
        realtimePublisher,
      })
      response.status(200).json({ conversation })
    },

    async listConversationEvents(request, response) {
      const page = await listConversationEventsForBusiness({
        businessId: request.authenticatedUser.businessId,
        conversationId: request.params.conversationId,
        filters: request.validatedQuery,
      })
      response.status(200).json(page)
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
