import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { ApplicationError } from '../utils/applicationError.js'
import { encodePaginationCursor } from '../utils/paginationCursor.js'
import { RESOLVED_CONVERSATION_STATUS } from '../utils/conversationValues.js'
import {
  findCustomerForBusiness,
  findCustomerByEmailForBusiness,
  insertCustomer,
  lockCustomerEmailForBusiness,
  upsertCustomerByExternalId,
} from '../repositories/customersRepository.js'
import {
  insertConversation,
  findConversationForBusiness,
  findConversationsPageForBusiness,
  lockConversationForBusiness,
  updateConversationStatusAndMode,
  touchConversationLastMessageAt,
} from '../repositories/conversationsRepository.js'
import { insertMessage, findMessagesPageForConversation } from '../repositories/messagesRepository.js'
import { findUserInBusiness } from '../repositories/usersRepository.js'
import {
  countLabelsInBusiness,
  replaceConversationLabels,
} from '../repositories/labelsRepository.js'

const STAFF_SENDER_TYPE = 'agent'
const CONVERSATION_NOT_FOUND_MESSAGE = 'Conversation not found.'
const CUSTOMER_NOT_FOUND_MESSAGE = 'Customer not found.'
const CONVERSATION_RESOLVED_MESSAGE = 'This conversation is resolved. Reopen it before sending a message.'
const MESSAGE_NOT_SENT_MESSAGE = 'Your message could not be sent. Please try again.'

// The newest message, for the inbox preview. null when the conversation has no messages yet.
function toPublicLastMessage(conversationRow) {
  if (conversationRow.last_message_preview === null || conversationRow.last_message_preview === undefined) {
    return null
  }
  return {
    preview: conversationRow.last_message_preview,
    senderType: conversationRow.last_message_sender_type,
    createdAt: conversationRow.last_message_created_at,
  }
}

export function toPublicConversation(conversationRow) {
  return {
    id: conversationRow.id,
    customerId: conversationRow.customer_id,
    customerName: conversationRow.customer_name,
    customerEmail: conversationRow.customer_email,
    channel: conversationRow.channel,
    mode: conversationRow.mode,
    status: conversationRow.status,
    assignedAgentId: conversationRow.assigned_agent_id,
    labels: conversationRow.labels,
    origin: {
      status: conversationRow.origin_detection_status,
      countryCode: conversationRow.origin_country_code,
      countryName: conversationRow.origin_country_name,
      region: conversationRow.origin_region,
      flagImageUrl: conversationRow.origin_flag_image_url,
      languages: conversationRow.origin_languages,
      currencies: conversationRow.origin_currencies,
      detectedAt: conversationRow.origin_detected_at,
    },
    lastMessage: toPublicLastMessage(conversationRow),
    lastMessageAt: conversationRow.last_message_at,
    resolvedAt: conversationRow.resolved_at,
    createdAt: conversationRow.created_at,
    updatedAt: conversationRow.updated_at,
  }
}

function toPublicMessage(messageRow) {
  return {
    id: messageRow.id,
    conversationId: messageRow.conversation_id,
    senderType: messageRow.sender_type,
    senderId: messageRow.sender_id,
    body: messageRow.body,
    createdAt: messageRow.created_at,
  }
}

// Reuses a customer in this business, otherwise creates one. Safe under concurrent requests (#28).
// - With an external id: the external id is the identity. One atomic upsert on it; email is stored
//   but not used to match, so two external users who share an email stay separate customers.
// - With only an email: an advisory lock serializes requests for that email, then find or insert.
// - With neither: always a new customer.
// The executor must be a transaction client (the advisory lock lasts until the transaction ends).
async function findOrCreateCustomerForBusiness(transactionClient, { businessId, newCustomer }) {
  if (newCustomer.externalId) {
    return upsertCustomerByExternalId(transactionClient, { businessId, ...newCustomer })
  }

  if (newCustomer.email) {
    await lockCustomerEmailForBusiness(transactionClient, { businessId, email: newCustomer.email })
    const existingCustomerRow = await findCustomerByEmailForBusiness(transactionClient, {
      businessId,
      email: newCustomer.email,
    })
    if (existingCustomerRow) {
      return existingCustomerRow
    }
  }

  return insertCustomer(transactionClient, { businessId, ...newCustomer })
}

// Inserts a message and moves the conversation to the top of the inbox, in the same transaction.
async function insertMessageAndTouchConversation(
  databaseExecutor,
  { businessId, conversationId, senderType, senderId, body },
) {
  const messageRow = await insertMessage(databaseExecutor, { businessId, conversationId, senderType, senderId, body })
  await touchConversationLastMessageAt(databaseExecutor, { businessId, conversationId })
  return messageRow
}

// Creates a conversation for an existing customer or a new one, with an optional first message.
export async function createConversationForBusiness({ businessId, staffUserId, input }) {
  return runInTransaction(async (client) => {
    const customerRow = input.customerId
      ? await findCustomerForBusiness(client, { businessId, customerId: input.customerId })
      : await findOrCreateCustomerForBusiness(client, { businessId, newCustomer: input.newCustomer })
    if (!customerRow) {
      throw new ApplicationError(404, CUSTOMER_NOT_FOUND_MESSAGE)
    }

    const conversationRow = await insertConversation(client, { businessId, customerId: customerRow.id })
    if (input.firstMessageText) {
      await insertMessageAndTouchConversation(client, {
        businessId,
        conversationId: conversationRow.id,
        senderType: STAFF_SENDER_TYPE,
        senderId: staffUserId,
        body: input.firstMessageText,
      })
    }

    const savedConversationRow = await findConversationForBusiness(client, {
      businessId,
      conversationId: conversationRow.id,
    })
    return toPublicConversation(savedConversationRow)
  })
}

export async function listConversationsForBusiness({ businessId, staffUserId, filters }) {
  const fetchCount = filters.limit + 1
  const conversationRows = await findConversationsPageForBusiness(pool, {
    businessId,
    staffUserId,
    view: filters.view,
    status: filters.status,
    mode: filters.mode,
    customerId: filters.customerId,
    cursor: filters.cursor,
    fetchCount,
  })

  const hasMoreRows = conversationRows.length > filters.limit
  const pageRows = conversationRows.slice(0, filters.limit)
  const lastPageRow = pageRows[pageRows.length - 1]

  return {
    conversations: pageRows.map(toPublicConversation),
    nextCursor: hasMoreRows
      ? encodePaginationCursor({ sortValue: lastPageRow.sort_value, id: lastPageRow.id })
      : null,
  }
}

export async function getConversationForBusiness({ businessId, conversationId }) {
  const conversationRow = await findConversationForBusiness(pool, { businessId, conversationId })
  if (!conversationRow) {
    throw new ApplicationError(404, CONVERSATION_NOT_FOUND_MESSAGE)
  }
  return toPublicConversation(conversationRow)
}

// Changes status, mode and/or assignee. Moving to resolved sets resolved_at; reopening clears it.
// An assignee must be a staff member of this business; null unassigns the conversation.
export async function updateConversationForBusiness({ businessId, conversationId, changes }) {
  const hasAssignedAgentChange = changes.assignedAgentId !== undefined
  if (hasAssignedAgentChange && changes.assignedAgentId !== null) {
    const assigneeRow = await findUserInBusiness(pool, { businessId, userId: changes.assignedAgentId })
    if (!assigneeRow) {
      throw new ApplicationError(400, 'assignedAgentId must be a staff member of this business.')
    }
  }

  const isUpdated = await updateConversationStatusAndMode(pool, {
    businessId,
    conversationId,
    status: changes.status,
    mode: changes.mode,
    hasAssignedAgentChange,
    assignedAgentId: changes.assignedAgentId ?? null,
  })
  if (!isUpdated) {
    throw new ApplicationError(404, CONVERSATION_NOT_FOUND_MESSAGE)
  }
  return getConversationForBusiness({ businessId, conversationId })
}

// Replaces the conversation's label set. Every label must belong to this business.
export async function replaceConversationLabelsForBusiness({ businessId, conversationId, labelIds }) {
  await runInTransaction(async (client) => {
    const lockedConversationRow = await lockConversationForBusiness(client, { businessId, conversationId })
    if (!lockedConversationRow) {
      throw new ApplicationError(404, CONVERSATION_NOT_FOUND_MESSAGE)
    }
    if (labelIds.length > 0) {
      const matchingLabelCount = await countLabelsInBusiness(client, { businessId, labelIds })
      if (matchingLabelCount !== labelIds.length) {
        throw new ApplicationError(400, 'Every label must belong to this business.')
      }
    }

    await replaceConversationLabels(client, { businessId, conversationId, labelIds })
  })
  return getConversationForBusiness({ businessId, conversationId })
}

// Returns one page of messages, oldest first within the page. nextCursor leads to older messages.
export async function listMessagesForConversation({ businessId, conversationId, filters }) {
  await getConversationForBusiness({ businessId, conversationId })

  const fetchCount = filters.limit + 1
  const messageRows = await findMessagesPageForConversation(pool, {
    businessId,
    conversationId,
    cursor: filters.cursor,
    fetchCount,
  })

  const hasMoreRows = messageRows.length > filters.limit
  const pageRowsNewestFirst = messageRows.slice(0, filters.limit)
  const oldestPageRow = pageRowsNewestFirst[pageRowsNewestFirst.length - 1]

  return {
    messages: pageRowsNewestFirst.reverse().map(toPublicMessage),
    nextCursor: hasMoreRows
      ? encodePaginationCursor({ sortValue: oldestPageRow.sort_value, id: oldestPageRow.id })
      : null,
  }
}

// Locks the conversation so the status check and the insert cannot race with a resolve.
// Returns the message and the updated conversation (for the inbox event) together in one transaction.
export async function postStaffMessageToConversation({ businessId, staffUserId, conversationId, body }) {
  try {
    return await runInTransaction(async (client) => {
      const lockedConversationRow = await lockConversationForBusiness(client, { businessId, conversationId })
      if (!lockedConversationRow) {
        throw new ApplicationError(404, CONVERSATION_NOT_FOUND_MESSAGE)
      }
      if (lockedConversationRow.status === RESOLVED_CONVERSATION_STATUS) {
        throw new ApplicationError(409, CONVERSATION_RESOLVED_MESSAGE)
      }

      const messageRow = await insertMessageAndTouchConversation(client, {
        businessId,
        conversationId,
        senderType: STAFF_SENDER_TYPE,
        senderId: staffUserId,
        body,
      })

      // Read the conversation inside the transaction so we have the updated lastMessageAt
      const conversationRow = await findConversationForBusiness(client, { businessId, conversationId })
      if (!conversationRow) {
        throw new ApplicationError(404, CONVERSATION_NOT_FOUND_MESSAGE)
      }

      return {
        message: toPublicMessage(messageRow),
        conversation: toPublicConversation(conversationRow),
      }
    })
  } catch (error) {
    if (error instanceof ApplicationError) {
      throw error
    }
    // The error handler logs the cause with its stack and the request context.
    throw new ApplicationError(500, MESSAGE_NOT_SENT_MESSAGE, { cause: error })
  }
}
