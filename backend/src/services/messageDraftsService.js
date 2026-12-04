import { pool } from '../db/databasePool.js'
import { ApplicationError } from '../utils/applicationError.js'
import { RESOLVED_CONVERSATION_STATUS } from '../utils/conversationValues.js'
import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'
import { DEFAULT_AI_SETTINGS } from '../utils/businessConfigValues.js'
import { enqueueJob, supersedeQueuedJobs } from '../jobs/jobQueue.js'
import { appendMessageInTransaction, runConversationCommand } from './conversationMessagesService.js'
import { toStaffMessage } from './messageViews.js'
import { toDraftView } from './draftViews.js'
import {
  findConversationForBusiness,
  lockConversationForBusiness,
} from '../repositories/conversationsRepository.js'
import { findMessageBySourceDraftRevisionId } from '../repositories/messagesRepository.js'
import { findAiSettingsForBusiness } from '../repositories/businessConfigRepository.js'
import { insertConversationEvent } from '../repositories/conversationEventsRepository.js'
import { applyConversationTransition } from './conversationStateService.js'
import {
  ACTIVE_DRAFT_STATUSES,
  discardActiveDrafts,
  findDraftForBusiness,
  findDraftsForConversation,
  findRevisionForBusiness,
  insertDraft,
  insertRevision,
  lockDraftForBusiness,
  markDraftSent,
  setDraftCurrentRevision,
  supersedeQueuedRevisions,
} from '../repositories/messageDraftsRepository.js'

// Copilot drafts (#42): in Human Mode an agent's reply reaches the customer only through this module.
//
//   create    -> draft + revision 1, review job queued in the same transaction            (in_review)
//   revise    -> new revision; the old one is superseded if its review had not run         (in_review)
//   [worker]  -> review stored on the revision                       (awaiting_approval or review_failed)
//   approve   -> sends the revision's stored suggested_body                                (sent)
//   send-unreviewed -> sends the revision's own text, only after a recorded review failure (sent, audited)
//   discard   ->                                                                          (discarded)
//
// Invariants, checked under the conversation's row lock in the transaction that inserts the message:
//   I-H1 a Human Mode staff message comes only from approve (or send-unreviewed after a recorded failure).
//        appendMessageInTransaction refuses any other staff message in Human Mode.
//   I-H2 the request names a revision, never a text: the server sends the text it stored.
//   I-H3 only the draft's current revision can be sent.
//   I-H4 a blocking revision cannot be sent.
//   I-H5 the sender is the draft's author, in the same business, and the conversation's assignee or an
//        admin/owner (an unassigned conversation is assigned to the sender). Mode human, not resolved.
//   I-H6 one revision, one message (unique messages.source_draft_revision_id); the draft is sent in the same
//        transaction. A repeated send returns the first message.
//   I-H7 revisions and conversation_events are append-only (database triggers).
//
// Lock order, the same in every command: the conversation row, then the draft row.

export const DRAFT_REVIEW_QUEUE_NAME = 'draft_review'
// Review jobs run before most other work: an agent is waiting. Three attempts fit the latency budget (§7.4).
const DRAFT_REVIEW_JOB_PRIORITY = 10
const DRAFT_REVIEW_MAXIMUM_ATTEMPT_COUNT = 3

const HUMAN_MODE = 'human'
const CONVERSATION_NOT_FOUND_MESSAGE = 'Conversation not found.'
const DRAFT_NOT_FOUND_MESSAGE = 'Draft not found.'
const NOT_DRAFT_AUTHOR_MESSAGE = 'Only the author of this draft can change or send it.'
const NOT_HUMAN_MODE_MESSAGE = 'This conversation is not in human mode, so agents do not reply to it.'
const CONVERSATION_RESOLVED_MESSAGE = 'This conversation is resolved. Reopen it before replying.'
const NOT_ALLOWED_TO_REPLY_MESSAGE = 'Only the assigned agent, an admin or the owner can reply in this conversation.'
const OPEN_DRAFT_EXISTS_MESSAGE = 'You already have an open draft in this conversation.'
const DRAFT_CHANGED_MESSAGE = 'This draft changed since you loaded it. Reload it and try again.'
const DRAFT_CLOSED_MESSAGES = {
  sent: 'This draft was already sent.',
  discarded: 'This draft was discarded.',
}
const REVIEW_NOT_FINISHED_MESSAGE = 'The review of this reply has not finished yet.'
const REVIEW_FAILED_USE_UNREVIEWED_MESSAGE = 'The review of this reply failed. Edit it, or send it unreviewed.'
const NOT_CURRENT_REVISION_MESSAGE = 'Only the latest revision of a draft can be sent. Reload the draft.'
const NO_SUGGESTION_MESSAGE = 'The review offered no text that can be sent. Edit the reply and submit it again.'
const BLOCKING_REVISION_MESSAGE = 'This reply breaks a business rule and cannot be sent. Edit it and submit it again.'
const UNREVIEWED_ONLY_AFTER_FAILURE_MESSAGE = 'A reply can be sent unreviewed only when its review failed.'
const BYPASS_NOT_ALLOWED_MESSAGE = 'Your business does not allow sending replies without review.'
const DRAFT_NOT_SAVED_MESSAGE = 'Your draft could not be saved. Please try again.'
const MESSAGE_NOT_SENT_MESSAGE = 'Your message could not be sent. Please try again.'

function isStaffManager(user) {
  return STAFF_MANAGER_ROLES.includes(user.role)
}

// I-H5 (Q6 default): the assignee, an admin or the owner may reply. Anyone may reply in an unassigned
// conversation; sending there assigns it to them.
function canReplyInConversation(user, lockedConversationRow) {
  return (
    isStaffManager(user) ||
    lockedConversationRow.assigned_agent_id === null ||
    lockedConversationRow.assigned_agent_id === user.id
  )
}

function assertConversationTakesStaffReplies(user, lockedConversationRow) {
  if (lockedConversationRow.mode !== HUMAN_MODE) {
    throw new ApplicationError(409, NOT_HUMAN_MODE_MESSAGE)
  }
  if (lockedConversationRow.status === RESOLVED_CONVERSATION_STATUS) {
    throw new ApplicationError(409, CONVERSATION_RESOLVED_MESSAGE)
  }
  if (!canReplyInConversation(user, lockedConversationRow)) {
    throw new ApplicationError(403, NOT_ALLOWED_TO_REPLY_MESSAGE)
  }
}

function assertDraftIsActive(draftRow) {
  if (!ACTIVE_DRAFT_STATUSES.includes(draftRow.status)) {
    throw new ApplicationError(409, DRAFT_CLOSED_MESSAGES[draftRow.status])
  }
}

// Finds the author's draft and locks its conversation, then the draft (the lock order above).
async function lockAuthorsDraft(client, { businessId, user, draftId }) {
  const unlockedDraftRow = await findDraftForBusiness(client, { businessId, draftId })
  if (!unlockedDraftRow) {
    throw new ApplicationError(404, DRAFT_NOT_FOUND_MESSAGE)
  }
  if (unlockedDraftRow.author_user_id !== user.id) {
    throw new ApplicationError(403, NOT_DRAFT_AUTHOR_MESSAGE)
  }
  const lockedConversationRow = await lockConversationForBusiness(client, {
    businessId,
    conversationId: unlockedDraftRow.conversation_id,
  })
  const lockedDraftRow = await lockDraftForBusiness(client, { businessId, draftId })
  if (!lockedConversationRow || !lockedDraftRow) {
    throw new ApplicationError(404, DRAFT_NOT_FOUND_MESSAGE)
  }
  return { lockedConversationRow, lockedDraftRow }
}

// One review job per revision, committed with the revision (outbox). The revision id is the dedupe key.
async function enqueueRevisionReview(client, { businessId, draftId, revisionId }) {
  await enqueueJob(client, {
    queueName: DRAFT_REVIEW_QUEUE_NAME,
    businessId,
    payload: { draftId, revisionId },
    dedupeKey: revisionId,
    priority: DRAFT_REVIEW_JOB_PRIORITY,
    maximumAttemptCount: DRAFT_REVIEW_MAXIMUM_ATTEMPT_COUNT,
  })
}

async function readDraftView(executor, { businessId, draftId }) {
  return toDraftView(await findDraftForBusiness(executor, { businessId, draftId }))
}

// POST /api/conversations/:id/drafts. Saves the text as revision 1 and queues its review (202).
export async function createDraftForConversation({ businessId, user, conversationId, body, realtimePublisher }) {
  const { draft } = await runConversationCommand({ realtimePublisher, failureMessage: DRAFT_NOT_SAVED_MESSAGE }, async (client) => {
    const lockedConversationRow = await lockConversationForBusiness(client, { businessId, conversationId })
    if (!lockedConversationRow) {
      throw new ApplicationError(404, CONVERSATION_NOT_FOUND_MESSAGE)
    }
    assertConversationTakesStaffReplies(user, lockedConversationRow)

    // Under the conversation lock, so two creates by the same agent cannot both pass this check.
    const openDraftRows = await findDraftsForConversation(client, {
      businessId,
      conversationId,
      authorUserId: user.id,
      isActiveOnly: true,
    })
    if (openDraftRows.length > 0) {
      throw new ApplicationError(409, OPEN_DRAFT_EXISTS_MESSAGE)
    }

    const { id: draftId } = await insertDraft(client, { businessId, conversationId, authorUserId: user.id })
    const revisionRow = await insertRevision(client, {
      businessId,
      draftId,
      revisionNumber: 1,
      inputBody: body,
      createdByUserId: user.id,
    })
    await setDraftCurrentRevision(client, { businessId, draftId, revisionId: revisionRow.id })
    await enqueueRevisionReview(client, { businessId, draftId, revisionId: revisionRow.id })

    return { draft: await readDraftView(client, { businessId, draftId }), events: [] }
  })
  return draft
}

// GET /api/conversations/:id/drafts. The open drafts, to restore the composer after a reconnect.
// An agent sees only their own drafts. Admins and owners see everyone's, unless they ask for mine=true.
export async function listOpenDraftsForConversation({ businessId, user, conversationId, isMineOnly }) {
  const conversationRow = await findConversationForBusiness(pool, { businessId, conversationId })
  if (!conversationRow) {
    throw new ApplicationError(404, CONVERSATION_NOT_FOUND_MESSAGE)
  }
  const isOwnDraftsOnly = isMineOnly || !isStaffManager(user)
  const draftRows = await findDraftsForConversation(pool, {
    businessId,
    conversationId,
    authorUserId: isOwnDraftsOnly ? user.id : null,
    isActiveOnly: true,
  })
  return draftRows.map(toDraftView)
}

// GET /api/drafts/:draftId. The author, an admin or the owner.
export async function getDraftForBusiness({ businessId, user, draftId }) {
  const draftRow = await findDraftForBusiness(pool, { businessId, draftId })
  if (!draftRow || (draftRow.author_user_id !== user.id && !isStaffManager(user))) {
    throw new ApplicationError(404, DRAFT_NOT_FOUND_MESSAGE)
  }
  return toDraftView(draftRow)
}

// POST /api/drafts/:draftId/revisions. The agent's edit (of their text or of the suggestion) becomes a new
// revision with its own review. baseRevisionId must be the current revision, else 409 (optimistic concurrency).
export async function submitDraftRevision({ businessId, user, draftId, body, baseRevisionId, realtimePublisher }) {
  const { draft } = await runConversationCommand({ realtimePublisher, failureMessage: DRAFT_NOT_SAVED_MESSAGE }, async (client) => {
    const { lockedConversationRow, lockedDraftRow } = await lockAuthorsDraft(client, { businessId, user, draftId })
    assertDraftIsActive(lockedDraftRow)
    if (lockedDraftRow.current_revision_id !== baseRevisionId) {
      throw new ApplicationError(409, DRAFT_CHANGED_MESSAGE)
    }
    assertConversationTakesStaffReplies(user, lockedConversationRow)

    const baseRevisionRow = await findRevisionForBusiness(client, { businessId, revisionId: baseRevisionId })
    const supersededRevisionIds = await supersedeQueuedRevisions(client, { businessId, draftId })
    for (const supersededRevisionId of supersededRevisionIds) {
      await supersedeQueuedJobs(client, {
        businessId,
        queueNames: [DRAFT_REVIEW_QUEUE_NAME],
        dedupeKey: supersededRevisionId,
      })
    }

    const revisionRow = await insertRevision(client, {
      businessId,
      draftId,
      revisionNumber: baseRevisionRow.revision_number + 1,
      inputBody: body,
      createdByUserId: user.id,
    })
    await setDraftCurrentRevision(client, { businessId, draftId, revisionId: revisionRow.id })
    await enqueueRevisionReview(client, { businessId, draftId, revisionId: revisionRow.id })

    return { draft: await readDraftView(client, { businessId, draftId }), events: [] }
  })
  return draft
}

// POST /api/drafts/:draftId/discard. The author gives the draft up; a queued review is not run.
export async function discardDraft({ businessId, user, draftId, realtimePublisher }) {
  const { draft } = await runConversationCommand({ realtimePublisher, failureMessage: DRAFT_NOT_SAVED_MESSAGE }, async (client) => {
    const { lockedDraftRow } = await lockAuthorsDraft(client, { businessId, user, draftId })
    assertDraftIsActive(lockedDraftRow)
    await discardActiveDrafts(client, {
      businessId,
      conversationId: lockedDraftRow.conversation_id,
      draftId,
      reason: 'agent',
    })
    await supersedeQueuedJobs(client, {
      businessId,
      queueNames: [DRAFT_REVIEW_QUEUE_NAME],
      dedupeKey: lockedDraftRow.current_revision_id,
    })
    return { draft: await readDraftView(client, { businessId, draftId }), events: [] }
  })
  return draft
}

// POST /api/drafts/:draftId/approve. Sends the current revision's stored suggestion (I-H1 to I-H6).
// Returns { message, draft, replayed }: replayed is true when this revision was already sent (200, not 201).
export function approveDraftRevision({ businessId, user, draftId, revisionId, realtimePublisher }) {
  return sendDraftRevision({ businessId, user, draftId, revisionId, realtimePublisher, isUnreviewed: false })
}

// POST /api/drafts/:draftId/send-unreviewed. Q3: when the server recorded the review as failed, the agent may
// send their own text. The business's Copilot bypass policy decides who may. Always audited (review_bypassed).
export function sendDraftRevisionUnreviewed({ businessId, user, draftId, revisionId, realtimePublisher }) {
  return sendDraftRevision({ businessId, user, draftId, revisionId, realtimePublisher, isUnreviewed: true })
}

async function sendDraftRevision({ businessId, user, draftId, revisionId, realtimePublisher, isUnreviewed }) {
  const { message, draft, replayed } = await runConversationCommand(
    { realtimePublisher, failureMessage: MESSAGE_NOT_SENT_MESSAGE },
    async (client) => {
      const { lockedConversationRow, lockedDraftRow } = await lockAuthorsDraft(client, { businessId, user, draftId })

      // I-H6: a repeat of a send that already happened returns the first message and changes nothing.
      if (lockedDraftRow.status === 'sent' && lockedDraftRow.approved_revision_id === revisionId) {
        const sentMessageRow = await findMessageBySourceDraftRevisionId(client, {
          businessId,
          sourceDraftRevisionId: revisionId,
        })
        if (sentMessageRow) {
          return {
            message: sentMessageRow,
            draft: await readDraftView(client, { businessId, draftId }),
            replayed: true,
            events: [],
          }
        }
      }

      assertDraftIsActive(lockedDraftRow)
      // I-H3
      if (lockedDraftRow.current_revision_id !== revisionId) {
        throw new ApplicationError(409, NOT_CURRENT_REVISION_MESSAGE)
      }
      const revisionRow = await findRevisionForBusiness(client, { businessId, revisionId })
      const textToSend = isUnreviewed
        ? await checkUnreviewedSend(client, { businessId, user, lockedDraftRow, revisionRow })
        : checkApprovedSend({ lockedDraftRow, revisionRow })

      // I-H5
      assertConversationTakesStaffReplies(user, lockedConversationRow)
      if (lockedConversationRow.assigned_agent_id === null) {
        await applyConversationTransition(client, {
          businessId,
          lockedConversationRow,
          target: { assignedAgentId: user.id },
          actor: { type: 'agent', userId: user.id },
          reason: 'draft_sent',
        })
      }

      // I-H1, I-H2: the stored text, linked to its revision. The unique key makes a second insert impossible.
      const appended = await appendMessageInTransaction(client, {
        businessId,
        conversationId: lockedConversationRow.id,
        senderType: 'agent',
        senderId: user.id,
        body: textToSend,
        sourceDraftRevisionId: revisionRow.id,
      })
      await markDraftSent(client, { businessId, draftId, revisionId: revisionRow.id, approvedByUserId: user.id })
      await insertConversationEvent(client, {
        businessId,
        conversationId: lockedConversationRow.id,
        eventType: isUnreviewed ? 'review_bypassed' : 'draft_sent',
        actorType: 'agent',
        actorUserId: user.id,
        details: {
          draftId,
          revisionId: revisionRow.id,
          revisionNumber: revisionRow.revision_number,
          messageId: appended.message.id,
          ...(isUnreviewed ? { reviewError: revisionRow.review_error } : {}),
        },
      })

      return {
        message: appended.message,
        draft: await readDraftView(client, { businessId, draftId }),
        replayed: false,
        events: appended.events,
      }
    },
  )
  return { message: toStaffMessage(message), draft, replayed }
}

// Approve: the review completed, it is not blocking (I-H4), and it left a text to send. Returns that text.
function checkApprovedSend({ lockedDraftRow, revisionRow }) {
  if (lockedDraftRow.status === 'in_review' || revisionRow.review_status === 'queued') {
    throw new ApplicationError(409, REVIEW_NOT_FINISHED_MESSAGE)
  }
  if (revisionRow.review_status !== 'completed') {
    throw new ApplicationError(409, REVIEW_FAILED_USE_UNREVIEWED_MESSAGE)
  }
  if (revisionRow.is_blocking) {
    throw new ApplicationError(422, BLOCKING_REVISION_MESSAGE)
  }
  if (revisionRow.suggested_body === null) {
    throw new ApplicationError(409, NO_SUGGESTION_MESSAGE)
  }
  return revisionRow.suggested_body
}

// Send unreviewed: only a revision whose review the server recorded as failed. The checks that need no AI ran
// on it anyway, and a blocking result from them still stops the send. Returns the agent's own text.
async function checkUnreviewedSend(client, { businessId, user, lockedDraftRow, revisionRow }) {
  if (lockedDraftRow.status !== 'review_failed' || revisionRow.review_status !== 'failed') {
    throw new ApplicationError(409, UNREVIEWED_ONLY_AFTER_FAILURE_MESSAGE)
  }
  if (revisionRow.is_blocking) {
    throw new ApplicationError(422, BLOCKING_REVISION_MESSAGE)
  }
  const settingsRow = await findAiSettingsForBusiness(client, { businessId })
  const bypassPolicy = settingsRow?.copilot_bypass_policy ?? DEFAULT_AI_SETTINGS.copilotBypassPolicy
  const isAllowed = bypassPolicy === 'all_staff' || (bypassPolicy === 'managers_only' && isStaffManager(user))
  if (!isAllowed) {
    throw new ApplicationError(403, BYPASS_NOT_ALLOWED_MESSAGE)
  }
  return revisionRow.input_body
}
