import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { environmentConfig } from '../config/environmentConfig.js'
import { ApplicationError } from '../utils/applicationError.js'
import { findBusinessByWidgetKey } from '../repositories/businessesRepository.js'
import { insertCustomer } from '../repositories/customersRepository.js'
import {
  insertConversation,
  findConversationForBusiness,
  updateConversationOrigin,
  lockConversationForBusiness,
  updateConversationStatusAndMode,
  touchConversationLastMessageAt,
} from '../repositories/conversationsRepository.js'
import { insertMessage, findMessagesPageForConversation } from '../repositories/messagesRepository.js'
import { RESOLVED_CONVERSATION_STATUS } from '../utils/conversationValues.js'
import { detectOriginForIpAddress } from './geoOriginService.js'
import { toPublicConversation } from './conversationsService.js'
import {
  insertWidgetSession,
  findLiveWidgetSessionByTokenHash,
} from '../repositories/widgetSessionsRepository.js'
import { generateSessionToken, hashSessionToken } from './sessionTokenService.js'

const INVALID_WIDGET_KEY_MESSAGE = 'The widget key is not valid.'
const DEFAULT_VISITOR_NAME = 'Website visitor'
const OPEN_CONVERSATION_STATUS = 'open'
const SESSION_NOT_STARTED_MESSAGE = 'The chat could not be started. Please try again.'
const MESSAGE_NOT_SENT_MESSAGE = 'Your message could not be sent. Please try again.'

// Creates the visitor (customer), their conversation and a widget session token in one transaction.
// The widget key identifies the business. It is public, so it grants only this one-visitor session.
// The visitor's origin is looked up before the transaction opens, so no database lock waits on the network.
// Returns inboxConversation (for the staff inbox event) alongside the session data.
export async function startWidgetSessionForWidgetKey({ widgetKey, visitorName, visitorEmail, ipAddress }) {
  const businessRow = await findBusinessByWidgetKey(pool, { widgetKey })
  if (!businessRow) {
    throw new ApplicationError(401, INVALID_WIDGET_KEY_MESSAGE)
  }
  const visitorOrigin = await detectOriginForIpAddress(ipAddress)

  try {
    return await runInTransaction(async (client) => {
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

      // Read the conversation for the inbox event
      const inboxConversationRow = await findConversationForBusiness(client, {
        businessId: businessRow.id,
        conversationId: conversationRow.id,
      })

      return {
        businessId: businessRow.id,
        sessionToken,
        business: { name: businessRow.name },
        customer: { id: customerRow.id, name: customerRow.name },
        conversation: { id: conversationRow.id },
        inboxConversation: toPublicConversation(inboxConversationRow),
      }
    })
  } catch (error) {
    if (error instanceof ApplicationError) {
      throw error
    }
    // The error handler logs the cause with its stack and the request context.
    throw new ApplicationError(500, SESSION_NOT_STARTED_MESSAGE, { cause: error })
  }
}

// Returns the live widget session for a token from the Authorization header, or null when it is
// unknown or expired. Shared by the REST middleware and the realtime gateway.
export async function findLiveWidgetSessionForToken(sessionToken) {
  return findLiveWidgetSessionByTokenHash(pool, hashSessionToken(sessionToken))
}

const VISITOR_MESSAGE_HISTORY_LIMIT = 50

// Returns the visitor's conversation and its newest messages, oldest first.
// Only fields the visitor may see are returned: no assigned agent and no sender ids.
export async function getWidgetConversationWithRecentMessages({ widgetSession }) {
  const conversationRow = await findConversationForBusiness(pool, {
    businessId: widgetSession.business_id,
    conversationId: widgetSession.conversation_id,
  })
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
    messages: messageRowsNewestFirst.reverse().map((messageRow) => ({
      id: messageRow.id,
      senderType: messageRow.sender_type,
      body: messageRow.body,
      createdAt: messageRow.created_at,
    })),
  }
}

const VISITOR_SENDER_TYPE = 'customer'

// Saves a visitor message. A visitor who writes to a resolved conversation reopens it, so agents see
// the new message. The conversation row is locked so this cannot race with a resolve.
// Returns the message and the updated conversation (for the inbox event) together in one transaction.
export async function postVisitorMessageToWidgetConversation({ widgetSession, body }) {
  try {
    return await runInTransaction(async (client) => {
      const lockedConversationRow = await lockConversationForBusiness(client, {
        businessId: widgetSession.business_id,
        conversationId: widgetSession.conversation_id,
      })
      if (lockedConversationRow.status === RESOLVED_CONVERSATION_STATUS) {
        await updateConversationStatusAndMode(client, {
          businessId: widgetSession.business_id,
          conversationId: widgetSession.conversation_id,
          status: OPEN_CONVERSATION_STATUS,
          mode: null,
        })
      }

      const messageRow = await insertMessage(client, {
        businessId: widgetSession.business_id,
        conversationId: widgetSession.conversation_id,
        senderType: VISITOR_SENDER_TYPE,
        senderId: widgetSession.customer_id,
        body,
      })
      await touchConversationLastMessageAt(client, {
        businessId: widgetSession.business_id,
        conversationId: widgetSession.conversation_id,
      })

      // Read the conversation inside the transaction so we have the updated lastMessageAt
      const conversationRow = await findConversationForBusiness(client, {
        businessId: widgetSession.business_id,
        conversationId: widgetSession.conversation_id,
      })

      return {
        message: {
          id: messageRow.id,
          conversationId: messageRow.conversation_id,
          senderType: messageRow.sender_type,
          body: messageRow.body,
          createdAt: messageRow.created_at,
        },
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
