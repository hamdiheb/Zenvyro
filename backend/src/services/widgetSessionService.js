import { pool } from '../db/databasePool.js'
import { environmentConfig } from '../config/environmentConfig.js'
import { ForbiddenError, NotFoundError, OperationFailedError, UnauthenticatedError, ValidationError } from '../shared/errors.js'
import { findBusinessByWidgetKey } from '../repositories/businessesRepository.js'
import { isEmbedOriginAllowed, normalizeWidgetOrigin } from '../utils/widgetOrigins.js'
import { insertCustomer, upsertCustomerByExternalId, isExternalCustomerBlocked } from '../repositories/customersRepository.js'
import {
  insertConversation,
  findConversationForBusiness,
  updateConversationOrigin,
} from '../repositories/conversationsRepository.js'
import { findMessagesPageForConversation } from '../repositories/messagesRepository.js'
import { buildOriginForCountryCode, normalizeCountryCode } from './geoOriginService.js'
import { emitConversationWebhook } from './webhooksService.js'
import { routeNewConversation } from './conversationRoutingService.js'
import { buildNewConversationNotices } from './staffNotifications.js'
import { toPublicConversation, toVisitorConversationState } from './conversationViews.js'
import { toVisitorMessage } from './messageViews.js'
import { appendMessageInTransaction, runConversationCommand } from './conversationMessagesService.js'
import { listMessagesAfterSequence } from './messageCatchUpService.js'
import {
  insertWidgetSession,
  findLiveWidgetSessionByTokenHash,
  linkWidgetSessionToConversation,
  lockWidgetSession,
} from '../repositories/widgetSessionsRepository.js'
import { readPublicWidgetConfiguration, readWidgetSettings } from './widgetSettingsService.js'
import { recordWidgetSeen } from './onboardingService.js'
import { generateSessionToken, hashSessionToken } from './sessionTokenService.js'
import { readVerifiedUserId } from './identityVerificationService.js'
import { readPrimaryLanguage } from '../utils/languageCodes.js'
import { CONVERSATION_NOT_FOUND_MESSAGE, MESSAGE_NOT_SENT_MESSAGE } from '../shared/messages.js'
import { runForBusiness } from '../db/tenantContext.js'

const INVALID_WIDGET_KEY_MESSAGE = 'The widget key is not valid.'
const ORIGIN_NOT_ALLOWED_MESSAGE = 'This chat is not available on this website.'
const BUSINESS_CLOSING_MESSAGE = 'This chat is not available right now.'
const CUSTOMER_BLOCKED_MESSAGE = 'This chat is not available.'
const DEFAULT_VISITOR_NAME = 'Website visitor'
const SESSION_NOT_STARTED_MESSAGE = 'The chat could not be started. Please try again.'
const VISITOR_SENDER_TYPE = 'customer'

// The business a widget key belongs to, if its chat may be used on this website.
// embedOrigin: the website the widget runs on, checked against the business's allowed list (#202).
export async function requireBusinessForWidget({ widgetKey, embedOrigin }) {
  const businessRow = await findBusinessByWidgetKey(pool, { widgetKey })
  if (!businessRow) {
    throw new UnauthenticatedError(INVALID_WIDGET_KEY_MESSAGE)
  }
  // A workspace waiting to be deleted (#203), or whose owner has not confirmed their email (#205), takes no new chats.
  if (businessRow.deletion_due_at || !businessRow.is_owner_email_verified) {
    throw new ForbiddenError(BUSINESS_CLOSING_MESSAGE)
  }
  if (!isEmbedOriginAllowed({ allowedOrigins: businessRow.allowed_widget_origins, embedOrigin })) {
    throw new ForbiddenError(ORIGIN_NOT_ALLOWED_MESSAGE)
  }
  return businessRow
}

// What the chat form shows before a session exists (#209).
export async function getWidgetSettings({ widgetKey, embedOrigin }) {
  const businessRow = await requireBusinessForWidget({ widgetKey, embedOrigin })
  return runForBusiness(businessRow.id, async () => {
    await recordWidgetSeen({ businessId: businessRow.id, embedOrigin })
    return {
      business: { name: businessRow.name, privacyNoticeUrl: businessRow.privacy_notice_url },
      widget: await readPublicWidgetConfiguration({ businessId: businessRow.id }),
    }
  })
}

// Starts a visitor's chat: only a widget session token. The customer and the conversation are created by the
// visitor's first message (#167), so opening the chat adds nothing to the inbox.
// The widget key identifies the business. It is public, so it grants only this one-visitor session.
export async function startWidgetSessionForWidgetKey(visitor) {
  const businessRow = await requireBusinessForWidget({ widgetKey: visitor.widgetKey, embedOrigin: visitor.embedOrigin ?? null })
  return runForBusiness(businessRow.id, () => startSessionForBusiness(businessRow, visitor))
}

async function startSessionForBusiness(businessRow, {
  embedOrigin = null,
  visitorName,
  visitorEmail,
  visitorCountryCode,
  userId = null,
  userHash = null,
  browserLanguageHeader = null,
}) {
  // The form asks for these, but the form is only a page: the server holds the rule too (#208).
  const { requireName, requireEmail } = await readWidgetSettings({ businessId: businessRow.id })
  if ((requireName && !visitorName) || (requireEmail && !visitorEmail)) {
    throw new ValidationError(`Please enter your ${requireName && !visitorName ? 'name' : 'email'} to start the chat.`)
  }
  // A missing or wrong signature is not an error: the visitor chats as an unverified visitor (#217).
  const verifiedUserId = await readVerifiedUserId({ businessId: businessRow.id, userId, userHash })
  if (verifiedUserId && (await isExternalCustomerBlocked(pool, { businessId: businessRow.id, externalId: verifiedUserId }))) {
    throw new ForbiddenError(CUSTOMER_BLOCKED_MESSAGE)
  }
  const sessionToken = generateSessionToken()
  try {
    await insertWidgetSession(pool, {
      verifiedUserId,
      visitorLanguage: readPrimaryLanguage(browserLanguageHeader),
      businessId: businessRow.id,
      visitorName: visitorName ?? null,
      visitorEmail: visitorEmail ?? null,
      visitorCountryCode: normalizeCountryCode(visitorCountryCode),
      tokenHash: hashSessionToken(sessionToken),
      durationSeconds: environmentConfig.widgetSessionDurationSeconds,
      embedOrigin: normalizeWidgetOrigin(embedOrigin),
    })
  } catch (error) {
    throw new OperationFailedError(SESSION_NOT_STARTED_MESSAGE, { cause: error })
  }
  return { sessionToken, business: { name: businessRow.name }, isIdentityVerified: verifiedUserId !== null }
}

// The conversation of a session, created now when this is the visitor's first message. Runs inside the message's
// transaction, so a message that fails leaves no empty conversation behind.
async function findOrCreateWidgetConversation(client, { widgetSession }) {
  if (widgetSession.conversation_id) {
    return { customerId: widgetSession.customer_id, conversationId: widgetSession.conversation_id, isNew: false }
  }
  const businessId = widgetSession.business_id
  const lockedSessionRow = await lockWidgetSession(client, { businessId, widgetSessionId: widgetSession.id })
  if (!lockedSessionRow) {
    throw new NotFoundError(CONVERSATION_NOT_FOUND_MESSAGE)
  }
  // Another message of the same visitor was first.
  if (lockedSessionRow.conversation_id) {
    return { customerId: lockedSessionRow.customer_id, conversationId: lockedSessionRow.conversation_id, isNew: false }
  }

  // Blocked after this session started, before its first message (#166).
  if (lockedSessionRow.is_identity_verified && (await isExternalCustomerBlocked(client, { businessId, externalId: lockedSessionRow.external_user_id }))) {
    throw new ForbiddenError(CUSTOMER_BLOCKED_MESSAGE)
  }

  // A verified visitor is the customer with their id, the same one in every chat. Their name and email only fill a
  // new customer: what the website sends next to the id is not signed, so it never overwrites a known customer.
  const customerValues = {
    businessId,
    name: lockedSessionRow.visitor_name ?? DEFAULT_VISITOR_NAME,
    email: lockedSessionRow.visitor_email,
  }
  const customerRow = lockedSessionRow.is_identity_verified
    ? await upsertCustomerByExternalId(client, { ...customerValues, externalId: lockedSessionRow.external_user_id })
    : await insertCustomer(client, { ...customerValues, externalId: null })
  const conversationRow = await insertConversation(client, {
    businessId,
    customerId: customerRow.id,
    isCustomerVerified: lockedSessionRow.is_identity_verified,
    language: lockedSessionRow.visitor_language,
  })
  await routeNewConversation(client, { businessId, conversationId: conversationRow.id, mode: conversationRow.mode })
  await emitConversationWebhook(client, { businessId, conversationId: conversationRow.id, eventType: 'conversation.created' })
  await updateConversationOrigin(client, {
    businessId,
    conversationId: conversationRow.id,
    origin: buildOriginForCountryCode(lockedSessionRow.visitor_country_code),
  })
  await linkWidgetSessionToConversation(client, {
    businessId,
    widgetSessionId: widgetSession.id,
    customerId: customerRow.id,
    conversationId: conversationRow.id,
  })
  return { customerId: customerRow.id, conversationId: conversationRow.id, isNew: true }
}

// Returns the live widget session for a token from the Authorization header, or null when it is
// unknown or expired. Shared by the REST middleware and the realtime gateway.
export async function findLiveWidgetSessionForToken(sessionToken) {
  return findLiveWidgetSessionByTokenHash(pool, hashSessionToken(sessionToken))
}

const VISITOR_MESSAGE_HISTORY_LIMIT = 50

// Returns the visitor's conversation and its newest messages, oldest first. Before the visitor's first message there
// is no conversation yet: conversation is null and messages is empty.
// Only fields the visitor may see are returned: no assigned agent and no sender ids.
// Deleting a conversation cascades to its widget sessions, but the row can still vanish between the session
// check and this read, so a missing row is a 404 like in the message path, not a crash.
export async function getWidgetConversationWithRecentMessages({ widgetSession }) {
  if (!widgetSession.conversation_id) {
    return { business: { name: widgetSession.business_name }, conversation: null, messages: [] }
  }
  const conversationRow = await findConversationForBusiness(pool, {
    businessId: widgetSession.business_id,
    conversationId: widgetSession.conversation_id,
  })
  if (!conversationRow) {
    throw new NotFoundError(CONVERSATION_NOT_FOUND_MESSAGE)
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
      ...toVisitorConversationState(toPublicConversation(conversationRow)),
      createdAt: conversationRow.created_at,
    },
    messages: messageRowsNewestFirst.reverse().map(toVisitorMessage),
  }
}

// The messages the visitor missed while disconnected (#193). Before the first message there is nothing to miss.
export async function listWidgetMessagesAfterSequence({ widgetSession, filters }) {
  if (!widgetSession.conversation_id) {
    return { messages: [], nextAfterSequence: null }
  }
  return listMessagesAfterSequence({
    businessId: widgetSession.business_id,
    conversationId: widgetSession.conversation_id,
    ...filters,
    toView: toVisitorMessage,
  })
}

// A visitor message. The first one creates the conversation and announces it to the inbox. The shared append rules reopen the conversation when it was resolved.
// replayed is true when clientMessageId matched a message already saved: nothing new was written.
export async function postVisitorMessageToWidgetConversation({
  widgetSession,
  body,
  clientMessageId = null,
  realtimePublisher,
}) {
  const { message: messageRow, replayed } = await runConversationCommand(
    { realtimePublisher, failureMessage: MESSAGE_NOT_SENT_MESSAGE },
    async (client) => {
      const businessId = widgetSession.business_id
      const { customerId, conversationId, isNew } = await findOrCreateWidgetConversation(client, { widgetSession })
      const result = await appendMessageInTransaction(client, {
        businessId,
        conversationId,
        senderType: VISITOR_SENDER_TYPE,
        senderId: customerId,
        body,
        clientMessageId,
      })
      if (!isNew) {
        return result
      }
      return {
        ...result,
        events: [
          // First, so the visitor's open socket is in the room before the message is sent to it.
          { type: 'widget_session.conversation_started', widgetSessionId: widgetSession.id, conversationId },
          { type: 'conversation.created', businessId, conversation: result.conversation },
          ...result.events,
          ...buildNewConversationNotices({ businessId, conversation: result.conversation }),
        ],
      }
    },
  )
  return { message: toVisitorMessage(messageRow), replayed }
}
