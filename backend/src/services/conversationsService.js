import { pool } from '../db/databasePool.js'
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../shared/errors.js'
import { CONVERSATION_STATUSES } from '../utils/conversationValues.js'
import { encodePaginationCursor } from '../utils/paginationCursor.js'
import { toStaffMessage } from './messageViews.js'
import { emitConversationWebhook } from './webhooksService.js'
import { toPublicConversation } from './conversationViews.js'
import { listMessagesAfterSequence } from './messageCatchUpService.js'
import { appendMessageInTransaction, runConversationCommand } from './conversationMessagesService.js'
import {
  findCustomerForBusiness,
  findCustomerByEmailForBusiness,
  insertCustomer,
  lockCustomerEmailForBusiness,
  upsertCustomerByExternalId,
} from '../repositories/customersRepository.js'
import {
  countConversationsByStatus,
  findRatingSummary,
  insertConversation,
  findConversationForBusiness,
  findConversationsPageForBusiness,
  lockConversationForBusiness,
} from '../repositories/conversationsRepository.js'
import { findMessagesPageForConversation, findRecentMessagesForConversation } from '../repositories/messagesRepository.js'
import { enqueueAutopilotReply } from './autopilotTrigger.js'
import { findUserInBusiness } from '../repositories/usersRepository.js'
import { findConversationEvents } from '../repositories/conversationEventsRepository.js'
import {
  applyConversationTransition,
  assertConversationFound,
  isStaffManager,
  readConversationPolicies,
} from './conversationStateService.js'
import {
  AI_MODE,
  ESCALATED_STATUS,
  HUMAN_MODE,
  OPEN_STATUS,
  RESOLVED_STATUS,
  canHandBackToAi,
  invalidTransitionMessage,
  isStaffStatusTransitionAllowed,
} from './conversationStateMachine.js'
import {
  countLabelsInBusiness,
  replaceConversationLabels,
} from '../repositories/labelsRepository.js'
import { findTeamForBusiness, isTeamMember } from '../repositories/teamsRepository.js'
import { requireVerifiedWorkspace } from './emailVerificationService.js'

const STAFF_SENDER_TYPE = 'agent'
const CONVERSATION_NOT_FOUND_MESSAGE = 'Conversation not found.'
const CUSTOMER_NOT_FOUND_MESSAGE = 'Customer not found.'
const CONVERSATION_NOT_CREATED_MESSAGE = 'The conversation could not be created. Please try again.'
const CONVERSATION_NOT_UPDATED_MESSAGE = 'The conversation could not be updated. Please try again.'
const LABELS_NOT_UPDATED_MESSAGE = 'The labels could not be updated. Please try again.'
const MESSAGE_NOT_SENT_MESSAGE = 'Your message could not be sent. Please try again.'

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

// Creates a conversation for an existing customer or a new one. The first reply is sent as a draft (#42).
export async function createConversationForBusiness({ businessId, input, realtimePublisher }) {
  const { conversation } = await runConversationCommand({ realtimePublisher, failureMessage: CONVERSATION_NOT_CREATED_MESSAGE }, async (client) => {
    const customerRow = input.customerId
      ? await findCustomerForBusiness(client, { businessId, customerId: input.customerId })
      : await findOrCreateCustomerForBusiness(client, { businessId, newCustomer: input.newCustomer })
    if (!customerRow) {
      throw new NotFoundError(CUSTOMER_NOT_FOUND_MESSAGE)
    }

    const conversationRow = await insertConversation(client, { businessId, customerId: customerRow.id })
    await emitConversationWebhook(client, { businessId, conversationId: conversationRow.id, eventType: 'conversation.created' })
    const savedConversationRow = await findConversationForBusiness(client, {
      businessId,
      conversationId: conversationRow.id,
    })
    const conversation = toPublicConversation(savedConversationRow)
    return { conversation, events: [{ type: 'conversation.created', businessId, conversation }] }
  })
  return conversation
}

export async function listConversationsForBusiness({ businessId, staffUserId, filters }) {
  const fetchCount = filters.limit + 1
  const conversationRows = await findConversationsPageForBusiness(pool, {
    businessId,
    staffUserId,
    ...filters,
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

const RATING_SUMMARY_DAYS = 30

// How many conversations the business has in each status, for example { open: 3, pending: 0, ... } (#193).
export async function countConversationsForBusiness({ businessId }) {
  const countRows = await countConversationsByStatus(pool, { businessId })
  const countByStatus = new Map(countRows.map((row) => [row.status, row.conversation_count]))
  return Object.fromEntries(CONVERSATION_STATUSES.map((status) => [status, countByStatus.get(status) ?? 0]))
}

// The average visitor rating (#216), for example { averageScore: 4.6, ratingCount: 12, days: 30 }.
export async function getRatingSummary({ businessId }) {
  const summaryRow = await findRatingSummary(pool, { businessId, days: RATING_SUMMARY_DAYS })
  return { averageScore: summaryRow.average_score, ratingCount: summaryRow.rating_count, days: RATING_SUMMARY_DAYS }
}

export async function getConversationForBusiness({ businessId, conversationId }) {
  const conversationRow = await findConversationForBusiness(pool, { businessId, conversationId })
  if (!conversationRow) {
    throw new NotFoundError(CONVERSATION_NOT_FOUND_MESSAGE)
  }
  return toPublicConversation(conversationRow)
}

const STAFF_ACTOR_TYPE = 'agent'
const FORBIDDEN_MESSAGE = 'You do not have permission to do this.'
const RESOLVED_COMMAND_MESSAGE = 'This conversation is resolved. Reopen it first.'
const ASSIGNED_TO_SOMEONE_ELSE_MESSAGE = 'This conversation is assigned to another agent. Ask an admin to reassign it.'

function staffActor(user) {
  return { type: STAFF_ACTOR_TYPE, userId: user.id }
}

// Locks the conversation, runs decide(lockedRow, client) to get the transition, applies it and returns the
// conversation as it is after the commit. An unchanged conversation is returned as it is, with no event.
async function runStaffTransition({ businessId, conversationId, realtimePublisher }, decide) {
  const { conversation } = await runConversationCommand({ realtimePublisher, failureMessage: CONVERSATION_NOT_UPDATED_MESSAGE }, async (client) => {
    const lockedConversationRow = await lockConversationForBusiness(client, { businessId, conversationId })
    assertConversationFound(lockedConversationRow)

    const transition = await decide(lockedConversationRow, client)
    const result = await applyConversationTransition(client, { businessId, lockedConversationRow, ...transition })
    if (result.isChanged) {
      return { conversation: result.conversation, events: result.events }
    }
    const conversationRow = await findConversationForBusiness(client, { businessId, conversationId })
    return { conversation: toPublicConversation(conversationRow), events: [] }
  })
  return conversation
}

// PATCH: status and/or assignee. The mode is changed only by takeover and hand-to-ai.
//   status     checked against the state machine (409 when the move is not allowed). Escalating hands the
//              conversation to a human; reopening a resolved one puts it back in the business default mode.
//   assignee   a staff member of this business, or null. An agent may only assign it to themselves or
//              unassign themselves; owners and admins may assign anyone.
//   team       a team of this business, or null (#230). An assignee who is not in the new team is taken off, so it is
//              free for that team. An agent cannot do this to a conversation of another agent.
export async function updateConversationForBusiness({ businessId, user, conversationId, changes, realtimePublisher }) {
  return runStaffTransition({ businessId, conversationId, realtimePublisher }, async (lockedConversationRow, client) => {
    const target = {}
    let reason = 'status_change'

    if (changes.status !== undefined && changes.status !== lockedConversationRow.status) {
      if (!isStaffStatusTransitionAllowed(lockedConversationRow.status, changes.status)) {
        throw new ConflictError(invalidTransitionMessage(lockedConversationRow.status, changes.status))
      }
      target.status = changes.status
      if (changes.status === ESCALATED_STATUS) {
        target.mode = HUMAN_MODE
        reason = 'escalation'
      } else if (lockedConversationRow.status === RESOLVED_STATUS) {
        target.mode = (await readConversationPolicies(client, { businessId })).defaultMode
        reason = 'reopen'
      }
    }

    if (changes.assignedAgentId !== undefined && changes.assignedAgentId !== lockedConversationRow.assigned_agent_id) {
      const isSelfChange = changes.assignedAgentId === user.id ||
        (changes.assignedAgentId === null && lockedConversationRow.assigned_agent_id === user.id)
      if (!isSelfChange && !isStaffManager(user)) {
        throw new ForbiddenError(FORBIDDEN_MESSAGE)
      }
      if (changes.assignedAgentId !== null) {
        const assigneeRow = await findUserInBusiness(client, { businessId, userId: changes.assignedAgentId })
        if (!assigneeRow) {
          throw new ValidationError('assignedAgentId must be a staff member of this business.')
        }
      }
      target.assignedAgentId = changes.assignedAgentId
    }

    if (changes.teamId !== undefined && changes.teamId !== lockedConversationRow.team_id) {
      const assigneeId = lockedConversationRow.assigned_agent_id
      if (assigneeId !== null && assigneeId !== user.id && !isStaffManager(user)) {
        throw new ForbiddenError(ASSIGNED_TO_SOMEONE_ELSE_MESSAGE)
      }
      if (changes.teamId !== null) {
        if (!(await findTeamForBusiness(client, { businessId, teamId: changes.teamId }))) {
          throw new ValidationError('teamId must be a team of this business.')
        }
        const isAssigneeInTeam =
          assigneeId === null || (await isTeamMember(client, { businessId, teamId: changes.teamId, userId: assigneeId }))
        if (!isAssigneeInTeam && changes.assignedAgentId === undefined) {
          target.assignedAgentId = null
        }
      }
      target.teamId = changes.teamId
    }

    return {
      target,
      actor: staffActor(user),
      reason,
      escalationReason: changes.escalationReason ?? null,
      canAssignAutomatically: changes.assignedAgentId === undefined,
    }
  })
}

// Takeover: a human owns the next reply. Mode human, assigned to the caller, queued AI jobs cancelled, all in
// one transaction. Any staff member may take over (Q8), but an agent cannot take a conversation from another
// agent. Taking over again is a no-op.
export async function takeOverConversationForBusiness({ businessId, user, conversationId, realtimePublisher }) {
  return runStaffTransition({ businessId, conversationId, realtimePublisher }, async (lockedConversationRow) => {
    if (lockedConversationRow.status === RESOLVED_STATUS) {
      throw new ConflictError(RESOLVED_COMMAND_MESSAGE)
    }
    const currentAssigneeId = lockedConversationRow.assigned_agent_id
    if (currentAssigneeId !== null && currentAssigneeId !== user.id && !isStaffManager(user)) {
      throw new ForbiddenError(ASSIGNED_TO_SOMEONE_ELSE_MESSAGE)
    }
    return {
      target: { mode: HUMAN_MODE, assignedAgentId: user.id },
      actor: staffActor(user),
      reason: 'takeover',
      shouldCancelAiJobs: true,
    }
  })
}

// Hand to AI: the AI owns the next reply. Open drafts are discarded with reason mode_changed. An escalated
// conversation goes back to open, since a person decided the AI can carry on. Allowed to any staff member
// unless the business restricts hand-back to owners and admins (Q8). Handing back again is a no-op.
export async function handConversationToAiForBusiness({ businessId, user, conversationId, realtimePublisher }) {
  return runStaffTransition({ businessId, conversationId, realtimePublisher }, async (lockedConversationRow, client) => {
    // AI replies need a verified workspace (#205).
    await requireVerifiedWorkspace(client, { businessId })
    const { handBackPolicy } = await readConversationPolicies(client, { businessId })
    if (!canHandBackToAi({ handBackPolicy, isStaffManager: isStaffManager(user) })) {
      throw new ForbiddenError(FORBIDDEN_MESSAGE)
    }
    if (lockedConversationRow.status === RESOLVED_STATUS) {
      throw new ConflictError(RESOLVED_COMMAND_MESSAGE)
    }
    const target = { mode: AI_MODE }
    if (lockedConversationRow.status === ESCALATED_STATUS) {
      target.status = OPEN_STATUS
    }
    // The customer is still waiting when their message is the newest one: the AI answers it now (#44).
    // The job's dedupe key is the message id, so handing back twice queues one reply.
    const [newestMessageRow] = await findRecentMessagesForConversation(client, { businessId, conversationId, messageCount: 1 })
    if (newestMessageRow?.sender_type === 'customer') {
      await enqueueAutopilotReply(client, {
        businessId,
        conversationId,
        customerMessageId: newestMessageRow.id,
        delayMilliseconds: 0,
      })
    }
    return { target, actor: staffActor(user), reason: 'hand_back' }
  })
}

// One page of the audit trail of a conversation, oldest first within the page. nextCursor leads to older events.
export async function listConversationEventsForBusiness({ businessId, conversationId, filters }) {
  await getConversationForBusiness({ businessId, conversationId })
  const eventRows = await findConversationEvents(pool, {
    businessId,
    conversationId,
    beforeEventId: filters.beforeEventId,
    fetchCount: filters.limit + 1,
  })
  const pageRowsNewestFirst = eventRows.slice(0, filters.limit)
  const nextCursor = eventRows.length > filters.limit ? String(pageRowsNewestFirst.at(-1).id) : null
  const events = pageRowsNewestFirst.reverse().map((eventRow) => ({
    id: eventRow.id,
    type: eventRow.event_type,
    actorType: eventRow.actor_type,
    actorUserId: eventRow.actor_user_id,
    details: eventRow.details,
    createdAt: eventRow.created_at,
  }))
  return { events, nextCursor }
}

// Replaces the conversation's label set. Every label must belong to this business.
export async function replaceConversationLabelsForBusiness({ businessId, conversationId, labelIds, realtimePublisher }) {
  const { conversation } = await runConversationCommand({ realtimePublisher, failureMessage: LABELS_NOT_UPDATED_MESSAGE }, async (client) => {
    const lockedConversationRow = await lockConversationForBusiness(client, { businessId, conversationId })
    if (!lockedConversationRow) {
      throw new NotFoundError(CONVERSATION_NOT_FOUND_MESSAGE)
    }
    if (labelIds.length > 0) {
      const matchingLabelCount = await countLabelsInBusiness(client, { businessId, labelIds })
      if (matchingLabelCount !== labelIds.length) {
        throw new ValidationError('Every label must belong to this business.')
      }
    }

    await replaceConversationLabels(client, { businessId, conversationId, labelIds })
    const conversationRow = await findConversationForBusiness(client, { businessId, conversationId })
    const conversation = toPublicConversation(conversationRow)
    return { conversation, events: [{ type: 'conversation.updated', businessId, conversation }] }
  })
  return conversation
}

// Returns one page of messages, oldest first within the page. nextCursor leads to older messages.
export async function listMessagesForConversation({ businessId, conversationId, filters }) {
  await getConversationForBusiness({ businessId, conversationId })
  if (filters.afterSequence !== undefined) {
    return listMessagesAfterSequence({ businessId, conversationId, ...filters, toView: toStaffMessage })
  }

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
    messages: pageRowsNewestFirst.reverse().map(toStaffMessage),
    nextCursor: hasMoreRows
      ? encodePaginationCursor({ sortValue: oldestPageRow.sort_value, id: oldestPageRow.id })
      : null,
  }
}

// A staff reply. The shared append rules decide what happens when the conversation is resolved (409).
// replayed is true when clientMessageId matched a message already saved: nothing new was written.
export async function postStaffMessageToConversation({
  businessId,
  staffUserId,
  conversationId,
  body,
  clientMessageId = null,
  realtimePublisher,
}) {
  const { message: messageRow, replayed } = await runConversationCommand(
    { realtimePublisher, failureMessage: MESSAGE_NOT_SENT_MESSAGE },
    (client) =>
      appendMessageInTransaction(client, {
        businessId,
        conversationId,
        senderType: STAFF_SENDER_TYPE,
        senderId: staffUserId,
        body,
        clientMessageId,
      }),
  )
  return { message: toStaffMessage(messageRow), replayed }
}
