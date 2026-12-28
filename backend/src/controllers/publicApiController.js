import {
  getConversationForBusiness,
  listConversationsForBusiness,
  listMessagesForConversation,
} from '../services/conversationsService.js'
import { getCustomerForBusiness, listCustomersForBusiness } from '../services/customersService.js'

// The public API, version 1 (#240): read only, one business, the one of the key. Its answers are written out field by field
// here, so a change for the inbox cannot change what customers built on, or show more than they were meant to see.
const toConversation = (conversation) => ({
  id: conversation.id,
  // The name and email of the customer need the scope customers:read.
  customerId: conversation.customerId,
  channel: conversation.channel,
  status: conversation.status,
  mode: conversation.mode,
  labels: (conversation.labels ?? []).map((label) => label.name),
  category: conversation.category,
  csatScore: conversation.csatScore,
  createdAt: conversation.createdAt,
  lastMessageAt: conversation.lastMessageAt,
  escalatedAt: conversation.escalatedAt,
  resolvedAt: conversation.resolvedAt,
})
const toMessage = (message) => ({ id: message.id, senderType: message.senderType, body: message.body, createdAt: message.createdAt })
const toCustomer = (customer) => ({
  id: customer.id,
  name: customer.name,
  email: customer.email,
  conversationCount: customer.conversationCount,
  lastConversationAt: customer.lastConversationAt,
  createdAt: customer.createdAt,
})

export async function getPublicConversations(request, response) {
  const { status, customerId, limit, cursor } = request.validatedQuery
  const page = await listConversationsForBusiness({
    businessId: request.apiKey.businessId,
    staffUserId: null,
    filters: { view: 'all', status, customerId, limit, cursor },
  })
  response.status(200).json({ conversations: page.conversations.map(toConversation), nextCursor: page.nextCursor })
}

export async function getPublicConversation(request, response) {
  const conversation = await getConversationForBusiness({
    businessId: request.apiKey.businessId,
    conversationId: request.params.conversationId,
  })
  response.status(200).json({ conversation: toConversation(conversation) })
}

export async function getPublicMessages(request, response) {
  const { limit, cursor } = request.validatedQuery
  const page = await listMessagesForConversation({
    businessId: request.apiKey.businessId,
    conversationId: request.params.conversationId,
    filters: { limit, cursor },
  })
  response.status(200).json({ messages: page.messages.map(toMessage), nextCursor: page.nextCursor })
}

export async function getPublicCustomers(request, response) {
  const page = await listCustomersForBusiness({ businessId: request.apiKey.businessId, ...request.validatedQuery })
  response.status(200).json({ customers: page.customers.map(toCustomer), nextCursor: page.nextCursor })
}

export async function getPublicCustomer(request, response) {
  const customer = await getCustomerForBusiness({ businessId: request.apiKey.businessId, customerId: request.params.customerId })
  response.status(200).json({ customer: toCustomer(customer) })
}
