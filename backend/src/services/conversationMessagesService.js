import { runInTransaction } from '../db/runInTransaction.js'
import { ApplicationError } from '../utils/applicationError.js'
import { RESOLVED_CONVERSATION_STATUS } from '../utils/conversationValues.js'
import {
  findConversationForBusiness,
  lockConversationForBusiness,
  touchConversationLastMessageAt,
  updateConversationStatusAndMode,
} from '../repositories/conversationsRepository.js'
import { insertMessage } from '../repositories/messagesRepository.js'
import { toPublicConversation } from './conversationViews.js'

// The one place where a message is written. Every sender (staff, website visitor, and later the AI worker
// and draft approval) goes through appendMessageInTransaction, so the rules below apply everywhere.
const SENDER_POLICIES = {
  // A visitor who writes to a resolved conversation reopens it, so agents see the new message.
  customer: { whenResolved: 'reopen' },
  // Staff must reopen a resolved conversation before they can reply.
  agent: { whenResolved: 'reject' },
}

const OPEN_CONVERSATION_STATUS = 'open'
const CONVERSATION_NOT_FOUND_MESSAGE = 'Conversation not found.'
const CONVERSATION_RESOLVED_MESSAGE = 'This conversation is resolved. Reopen it before sending a message.'

// Saves a message inside the caller's transaction. It does not open or commit a transaction, so a caller can
// add its own writes to the same commit. Returns the saved row, the public conversation and the realtime events.
// Nothing is published here: the caller publishes the events after COMMIT (see runConversationCommand).
export async function appendMessageInTransaction(
  transactionClient,
  { businessId, conversationId, senderType, senderId, body },
) {
  const senderPolicy = SENDER_POLICIES[senderType]
  if (!senderPolicy) {
    throw new Error(`No sender policy for sender type "${senderType}".`)
  }

  // The lock stops a resolve or a second reply from changing the status between the check and the insert.
  const lockedConversationRow = await lockConversationForBusiness(transactionClient, { businessId, conversationId })
  if (!lockedConversationRow) {
    throw new ApplicationError(404, CONVERSATION_NOT_FOUND_MESSAGE)
  }

  if (lockedConversationRow.status === RESOLVED_CONVERSATION_STATUS) {
    if (senderPolicy.whenResolved === 'reject') {
      throw new ApplicationError(409, CONVERSATION_RESOLVED_MESSAGE)
    }
    await updateConversationStatusAndMode(transactionClient, {
      businessId,
      conversationId,
      status: OPEN_CONVERSATION_STATUS,
      mode: null,
    })
  }

  const messageRow = await insertMessage(transactionClient, { businessId, conversationId, senderType, senderId, body })
  await touchConversationLastMessageAt(transactionClient, { businessId, conversationId })

  // Read the snapshot inside the transaction, so the event carries the state this commit will store.
  const conversationRow = await findConversationForBusiness(transactionClient, { businessId, conversationId })
  const conversation = toPublicConversation(conversationRow)

  return {
    message: messageRow,
    conversation,
    events: [
      { type: 'message.created', businessId, conversationId, message: messageRow },
      { type: 'conversation.updated', businessId, conversation },
    ],
  }
}

// Runs a write in one transaction, then publishes the events it returns, but only after COMMIT.
// The work function must return { events, ...result }. The caller gets the result without the events.
// Errors that are not ApplicationErrors become a 500 with failureMessage, and the cause is kept for logging.
export async function runConversationCommand({ realtimePublisher, failureMessage }, work) {
  let committedResult
  try {
    committedResult = await runInTransaction(work)
  } catch (error) {
    if (error instanceof ApplicationError) {
      throw error
    }
    // The error handler logs the cause with its stack and the request context.
    throw new ApplicationError(500, failureMessage, { cause: error })
  }

  const { events, ...result } = committedResult
  realtimePublisher.publish(events)
  return result
}
