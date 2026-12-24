import { pool } from '../db/databasePool.js'
import { environmentConfig } from '../config/environmentConfig.js'
import { ApplicationError } from '../utils/applicationError.js'
import { findBusinessByWidgetKey } from '../repositories/businessesRepository.js'
import { isEmbedOriginAllowed } from '../utils/widgetOrigins.js'
import { insertCustomer } from '../repositories/customersRepository.js'
import {
  insertConversation,
  findConversationForBusiness,
  updateConversationOrigin,
} from '../repositories/conversationsRepository.js'
import { findMessagesPageForConversation } from '../repositories/messagesRepository.js'
import { detectOriginForIpAddress } from './geoOriginService.js'
import { toPublicConversation } from './conversationViews.js'
import { toVisitorMessage } from './messageViews.js'
import { appendMessageInTransaction, runConversationCommand } from './conversationMessagesService.js'
import {
  insertWidgetSession,
  findLiveWidgetSessionByTokenHash,
} from '../repositories/widgetSessionsRepository.js'
import { generateSessionToken, hashSessionToken } from './sessionTokenService.js'

const INVALID_WIDGET_KEY_MESSAGE = 'The widget key is not valid.'
const ORIGIN_NOT_ALLOWED_MESSAGE = 'This chat is not available on this website.'
const BUSINESS_CLOSING_MESSAGE = 'This chat is not available right now.'
const DEFAULT_VISITOR_NAME = 'Website visitor'
const SESSION_NOT_STARTED_MESSAGE = 'The chat could not be started. Please try again.'
const MESSAGE_NOT_SENT_MESSAGE = 'Your message could not be sent. Please try again.'
const CONVERSATION_NOT_FOUND_MESSAGE = 'Conversation not found.'
const VISITOR_SENDER_TYPE = 'customer'

// Creates the visitor (customer), their conversation and a widget session token in one transaction.
// The widget key identifies the business. It is public, so it grants only this one-visitor session.
// The visitor's origin is looked up before the transaction opens, so no database lock waits on the network.
// The new conversation is announced to the business's inbox. The visitor is not in that room yet.
// embedOrigin: the website the widget runs on, checked against the business's allowed list (#202).
export async function startWidgetSessionForWidgetKey({
  widgetKey,
  embedOrigin = null,
  visitorName,
  visitorEmail,
  ipAddress,
  realtimePublisher,
}) {
  const businessRow = await findBusinessByWidgetKey(pool, { widgetKey })
  if (!businessRow) {
    throw new ApplicationError(401, INVALID_WIDGET_KEY_MESSAGE)
  }
  // A workspace waiting to be deleted (#203), or whose owner has not confirmed their email (#205), takes no new chats.
  if (businessRow.deletion_due_at || !businessRow.is_owner_email_verified) {
    throw new ApplicationError(403, BUSINESS_CLOSING_MESSAGE)
  }
  if (!isEmbedOriginAllowed({ allowedOrigins: businessRow.allowed_widget_origins, embedOrigin })) {
    throw new ApplicationError(403, ORIGIN_NOT_ALLOWED_MESSAGE)
  }
  const visitorOrigin = await detectOriginForIpAddress(ipAddress)

  return runConversationCommand({ realtimePublisher, failureMessage: SESSION_NOT_STARTED_MESSAGE }, async (client) => {
    const customerRow = await insertCustomer(client, {
      businessId: businessRow.id,
      name: visitorName ?? DEFAULT_VISITOR_NAME,
      email: visitorEmail ?? null,
      externalId: null,
    })
    const conversationRow = await insertConversation(client, {
      businessId: businessRow.id,
      customerId: customerRow.id,
    })
    await updateConversationOrigin(client, {
      businessId: businessRow.id,
      conversationId: conversationRow.id,
      origin: visitorOrigin,
    })

    const sessionToken = generateSessionToken()
    await insertWidgetSession(client, {
      businessId: businessRow.id,
      customerId: customerRow.id,
      conversationId: conversationRow.id,
      tokenHash: hashSessionToken(sessionToken),
      durationSeconds: environmentConfig.widgetSessionDurationSeconds,
    })

    const inboxConversationRow = await findConversationForBusiness(client, {
      businessId: businessRow.id,
      conversationId: conversationRow.id,
    })
    const inboxConversation = toPublicConversation(inboxConversationRow)

    return {
      sessionToken,
      business: { name: businessRow.name },
      customer: { id: customerRow.id, name: customerRow.name },
      conversation: { id: conversationRow.id },
      events: [{ type: 'conversation.created', businessId: businessRow.id, conversation: inboxConversation }],
    }
  })
}

// Returns the live widget session for a token from the Authorization header, or null when it is
// unknown or expired. Shared by the REST middleware and the realtime gateway.
export async function findLiveWidgetSessionForToken(sessionToken) {
  return findLiveWidgetSessionByTokenHash(pool, hashSessionToken(sessionToken))
}

const VISITOR_MESSAGE_HISTORY_LIMIT = 50

// Returns the visitor's conversation and its newest messages, oldest first.
// Only fields the visitor may see are returned: no assigned agent and no sender ids.
// Deleting a conversation cascades to its widget sessions, but the row can still vanish between the session
// check and this read, so a missing row is a 404 like in the message path, not a crash.
export async function getWidgetConversationWithRecentMessages({ widgetSession }) {
  const conversationRow = await findConversationForBusiness(pool, {
    businessId: widgetSession.business_id,
    conversationId: widgetSession.conversation_id,
  })
  if (!conversationRow) {
    throw new ApplicationError(404, CONVERSATION_NOT_FOUND_MESSAGE)
  }
  const messageRowsNewestFirst = await findMessagesPageForConversation(pool, {
    businessId: widgetSession.business_id,
    conversationId: widgetSession.conversation_id,
    cursor: null,
    fetchCount: VISITOR_MESSAGE_HISTORY_LIMIT,
  })

  return {
    business: { name: widgetSession.business_name },
    conversation: {
      id: conversationRow.id,
      status: conversationRow.status,
      createdAt: conversationRow.created_at,
    },
    messages: messageRowsNewestFirst.reverse().map(toVisitorMessage),
  }
}

// A visitor message. The shared append rules reopen the conversation when it was resolved.
// replayed is true when clientMessageId matched a message already saved: nothing new was written.
export async function postVisitorMessageToWidgetConversation({
  widgetSession,
  body,
  clientMessageId = null,
  realtimePublisher,
}) {
  const { message: messageRow, replayed } = await runConversationCommand(
    { realtimePublisher, failureMessage: MESSAGE_NOT_SENT_MESSAGE },
    (client) =>
      appendMessageInTransaction(client, {
        businessId: widgetSession.business_id,
        conversationId: widgetSession.conversation_id,
        senderType: VISITOR_SENDER_TYPE,
        senderId: widgetSession.customer_id,
        body,
        clientMessageId,
      }),
  )
  return { message: toVisitorMessage(messageRow), replayed }
}
