import { runInTransaction } from '../db/runInTransaction.js'
import { ConflictError, DomainError, NotFoundError, OperationFailedError } from '../shared/errors.js'
import { RESOLVED_CONVERSATION_STATUS } from '../utils/conversationValues.js'
import {
  findConversationForBusiness,
  lockConversationForBusiness,
  touchConversationLastMessageAt,
} from '../repositories/conversationsRepository.js'
import { findMessageByClientMessageId, insertMessage } from '../repositories/messagesRepository.js'
import { toPublicConversation } from './conversationViews.js'
import { writeConversationTransition, readConversationPolicies } from './conversationStateService.js'
import { AI_MODE, statusAfterMessage } from './conversationStateMachine.js'
import { enqueueAutopilotReply } from './autopilotTrigger.js'
import { enqueueReplyEmail } from '../jobs/replyEmailJob.js'

// The one place where a message is written. Every sender (staff, website visitor, the autopilot worker and
// draft approval) goes through appendMessageInTransaction, so the rules below apply everywhere.
const SENDER_POLICIES = {
  // A visitor who writes to a resolved conversation reopens it, so agents see the new message. In AI Mode the
  // message also queues an autopilot reply (#44).
  customer: { whenResolved: 'reopen', isDraftRequired: false, isAiModeRequired: false },
  // Staff must reopen a resolved conversation before they can reply. A staff reply reaches the customer only
  // from an approved draft revision (#42, I-H1), in every mode (#149): the draft commands pass
  // sourceDraftRevisionId, and they check the assignee (I-H5) and write a draft_sent event.
  agent: { whenResolved: 'reject', isDraftRequired: true, isAiModeRequired: false },
  // The autopilot writes only while the conversation is in AI Mode (I-A2). The job checks the rest of I-A2
  // (no newer customer message) under the same lock before it calls this.
  'ai': { whenResolved: 'reject', isDraftRequired: false, isAiModeRequired: true },
}

const CONVERSATION_NOT_FOUND_MESSAGE = 'Conversation not found.'
const CONVERSATION_RESOLVED_MESSAGE = 'This conversation is resolved. Reopen it before sending a message.'
// One answer for every reuse of a clientMessageId that is not a true retry, so it reveals nothing
// about the stored message (who sent it or what it says).
const CLIENT_MESSAGE_ID_REUSED_MESSAGE = 'clientMessageId was already used for a different message.'
export const DRAFT_REQUIRED_MESSAGE = 'Replies must be approved through drafts.'
export const AI_MODE_REQUIRED_MESSAGE = 'The AI can only reply while the conversation is in AI mode.'

// A retry is the same sender sending the same text again. Anything else reusing the id is refused.
function isSameMessage(storedMessageRow, { senderType, senderId, body }) {
  return (
    storedMessageRow.sender_type === senderType &&
    (storedMessageRow.sender_id ?? null) === (senderId ?? null) &&
    storedMessageRow.body === body
  )
}

// Saves a message inside the caller's transaction. It does not open or commit a transaction, so a caller can
// add its own writes to the same commit. Returns the saved row, the public conversation, the realtime events
// and replayed: whether the message already existed.
// Nothing is published here: the caller publishes the events after COMMIT (see runConversationCommand).
//
// clientMessageId (optional) makes the write idempotent: a second call with the same id in the same
// conversation returns the first message, changes nothing and publishes nothing (replayed: true).
//
// aiRunId: the ai_runs row of the AI reply (sender 'ai' only). Unique, so one run can never send twice (I-A3).
//
// sourceDraftRevisionId: the approved draft revision this message is sent from. Only the draft commands set it,
// after checking the revision under the same lock (messageDraftsService.js). Without it, a staff message in a
// Human Mode conversation is refused with 409: there is no other way to reach the customer.
export async function appendMessageInTransaction(
  transactionClient,
  {
    businessId,
    conversationId,
    senderType,
    senderId,
    body,
    clientMessageId = null,
    sourceDraftRevisionId = null,
    aiRunId = null,
  },
) {
  const senderPolicy = SENDER_POLICIES[senderType]
  if (!senderPolicy) {
    throw new Error(`No sender policy for sender type "${senderType}".`)
  }

  // The lock stops a resolve or a second reply from changing the status between the check and the insert.
  const lockedConversationRow = await lockConversationForBusiness(transactionClient, { businessId, conversationId })
  if (!lockedConversationRow) {
    throw new NotFoundError(CONVERSATION_NOT_FOUND_MESSAGE)
  }

  // Checked under the lock, so two concurrent sends with the same id cannot both insert. Checked before the
  // status rules, so a retry of a message that was saved still succeeds after the conversation was resolved,
  // and a visitor's retry does not reopen it.
  if (clientMessageId) {
    const storedMessageRow = await findMessageByClientMessageId(transactionClient, {
      businessId,
      conversationId,
      clientMessageId,
    })
    if (storedMessageRow) {
      if (!isSameMessage(storedMessageRow, { senderType, senderId, body })) {
        throw new ConflictError(CLIENT_MESSAGE_ID_REUSED_MESSAGE)
      }
      const conversationRow = await findConversationForBusiness(transactionClient, { businessId, conversationId })
      return {
        message: storedMessageRow,
        conversation: toPublicConversation(conversationRow),
        replayed: true,
        events: [],
      }
    }
  }

  if (senderPolicy.isDraftRequired && !sourceDraftRevisionId) {
    throw new ConflictError(DRAFT_REQUIRED_MESSAGE)
  }

  if (senderPolicy.isAiModeRequired && lockedConversationRow.mode !== AI_MODE) {
    throw new ConflictError(AI_MODE_REQUIRED_MESSAGE)
  }

  if (lockedConversationRow.status === RESOLVED_CONVERSATION_STATUS && senderPolicy.whenResolved === 'reject') {
    throw new ConflictError(CONVERSATION_RESOLVED_MESSAGE)
  }

  // State machine (#43): a customer message reopens a resolved conversation (in the business default mode) or a
  // pending one; a staff reply opens an escalated one. The change and its event commit with the message.
  let buildNotices = () => []
  const nextStatus = statusAfterMessage({ senderType, status: lockedConversationRow.status })
  if (nextStatus) {
    const target = { status: nextStatus }
    if (lockedConversationRow.status === RESOLVED_CONVERSATION_STATUS) {
      target.mode = (await readConversationPolicies(transactionClient, { businessId })).defaultMode
    }
    const transition = await writeConversationTransition(transactionClient, {
      businessId,
      lockedConversationRow,
      target,
      actor: senderType === 'customer' ? { type: 'customer' } : { type: 'agent', userId: senderId },
      reason: senderType === 'customer' ? 'customer_message' : 'staff_reply',
    })
    // A reopened conversation may have gone to someone automatically (#230): they are told.
    buildNotices = transition.buildNotices
  }

  const messageRow = await insertMessage(transactionClient, {
    businessId,
    conversationId,
    senderType,
    senderId,
    body,
    clientMessageId,
    sourceDraftRevisionId,
    aiRunId,
  })
  await touchConversationLastMessageAt(transactionClient, { businessId, conversationId })

  // Read the snapshot inside the transaction, so the event carries the state this commit will store.
  const conversationRow = await findConversationForBusiness(transactionClient, { businessId, conversationId })
  const conversation = toPublicConversation(conversationRow)

  // AI Mode: the customer's message asks for an AI reply, queued with this commit (#44). Read after the
  // transition, so a resolved conversation that reopened in AI Mode is answered too.
  if (senderType === 'customer' && conversationRow.mode === AI_MODE && conversationRow.status !== RESOLVED_CONVERSATION_STATUS) {
    await enqueueAutopilotReply(transactionClient, { businessId, conversationId, customerMessageId: messageRow.id })
  }
  // The visitor may have left: the reply is emailed when they are not back in two minutes (#228).
  if (senderType === 'agent') {
    await enqueueReplyEmail(transactionClient, { businessId, conversationId })
  }

  return {
    message: messageRow,
    conversation,
    replayed: false,
    events: [
      { type: 'message.created', businessId, conversationId, message: messageRow },
      { type: 'conversation.updated', businessId, conversation },
      ...buildNotices(conversation),
    ],
  }
}

// Runs a write in one transaction, then publishes the events it returns, but only after COMMIT.
// The work function must return { events, ...result }. The caller gets the result without the events.
// Unexpected errors become an OperationFailedError with failureMessage, and the cause is kept for logging.
export async function runConversationCommand({ realtimePublisher, failureMessage }, work) {
  let committedResult
  try {
    committedResult = await runInTransaction(work)
  } catch (error) {
    if (error instanceof DomainError) {
      throw error
    }
    // The error handler logs the cause with its stack and the request context.
    throw new OperationFailedError(failureMessage, { cause: error })
  }

  const { events, ...result } = committedResult
  realtimePublisher.publish(events)
  return result
}
