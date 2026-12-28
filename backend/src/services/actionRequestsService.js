import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { ConflictError, NotFoundError } from '../shared/errors.js'
import { insertConversationEvent } from '../repositories/conversationEventsRepository.js'
import {
  completeActionRequest,
  decideActionRequest,
  findActionRequest,
  findActionRequestsPage,
  insertActionRequest,
} from '../repositories/actionRequestsRepository.js'
import { encodePaginationCursor } from '../utils/paginationCursor.js'
import { recordAuditEvent } from './auditLogService.js'
import { buildActionRequestNotice } from './staffNotifications.js'
import { CONVERSATION_NOT_FOUND_MESSAGE } from '../shared/messages.js'

// Action requests (#236): the AI or a staff member asks for something such as a refund, an owner or admin approves or
// rejects it, and a person carries it out and marks it as done. Nothing here executes anything. Every step writes a
// conversation event, and the steps of staff also go to the workspace audit log, which outlives the conversation.
const NOT_FOUND_MESSAGE = 'Action request not found.'
const ALREADY_DECIDED_MESSAGE = 'This request was already approved or rejected.'
const NOT_APPROVED_MESSAGE = 'Only an approved request can be marked as done.'

// A person's name is null once their account is deleted.
const toPerson = (id, name) => (id ? { id, name } : null)

function toPublicActionRequest(row) {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    customerName: row.customer_name,
    kind: row.kind,
    orderName: row.order_name,
    details: row.details,
    status: row.status,
    isRequestedByAi: row.requested_by_type === 'ai',
    requestedBy: toPerson(row.requested_by_user_id, row.requested_by_name),
    decidedBy: toPerson(row.decided_by_user_id, row.decided_by_name),
    decidedAt: row.decided_at,
    decisionNote: row.decision_note,
    completedBy: toPerson(row.completed_by_user_id, row.completed_by_name),
    completedAt: row.completed_at,
    createdAt: row.created_at,
  }
}

const buildChangedEvent = (businessId, actionRequest) => ({ type: 'action_request.changed', businessId, actionRequest })

// step: requested, approved, rejected or completed. user is null when the AI asked.
async function recordStep(client, { businessId, actionRequest, step, user }) {
  await insertConversationEvent(client, {
    businessId,
    conversationId: actionRequest.conversationId,
    eventType: `action_${step}`,
    actorType: user ? 'agent' : 'ai',
    actorUserId: user?.id ?? null,
    details: { actionRequestId: actionRequest.id, kind: actionRequest.kind },
  })
  if (user) {
    await recordAuditEvent(client, {
      businessId,
      actorUserId: user.id,
      action: `action_request.${step}`,
      targetType: 'action_request',
      targetId: actionRequest.id,
      details: { kind: actionRequest.kind },
    })
  }
}

// The AI's own request, inside the transaction that sends its reply or hands over. requestedAction: { kind, orderName }.
// isNoticeNeeded is false after a hand-over: staff are told about that already. Returns the events to publish.
export async function requestActionAsAi(client, { businessId, conversationId, requestedAction, isNoticeNeeded }) {
  const row = await insertActionRequest(client, {
    businessId,
    conversationId,
    ...requestedAction,
    requestedByType: 'ai',
    isOnlyWhenNoneOpen: true,
  })
  if (!row) {
    return []
  }
  const actionRequest = toPublicActionRequest(row)
  await recordStep(client, { businessId, actionRequest, step: 'requested', user: null })
  return [
    buildChangedEvent(businessId, actionRequest),
    ...(isNoticeNeeded ? [buildActionRequestNotice({ businessId, actionRequest, kind: 'action_requested' })] : []),
  ]
}

export async function createActionRequest({ businessId, user, conversationId, kind, orderName, details, realtimePublisher }) {
  const actionRequest = await runInTransaction(async (client) => {
    const row = await insertActionRequest(client, {
      businessId,
      conversationId,
      kind,
      orderName,
      details,
      requestedByType: 'agent',
      requestedByUserId: user.id,
    })
    if (!row) {
      throw new NotFoundError(CONVERSATION_NOT_FOUND_MESSAGE)
    }
    const created = toPublicActionRequest(row)
    await recordStep(client, { businessId, actionRequest: created, step: 'requested', user })
    return created
  })
  realtimePublisher.publish([
    buildChangedEvent(businessId, actionRequest),
    buildActionRequestNotice({ businessId, actionRequest, kind: 'action_requested', actorUserId: user.id }),
  ])
  return actionRequest
}

export async function listActionRequests({ businessId, filters }) {
  const { limit, ...conditions } = filters
  const rows = await findActionRequestsPage(pool, { businessId, ...conditions, fetchCount: limit + 1 })
  const pageRows = rows.slice(0, limit)
  const lastRow = pageRows.at(-1)
  return {
    actionRequests: pageRows.map(toPublicActionRequest),
    nextCursor: rows.length > limit ? encodePaginationCursor({ sortValue: lastRow.sort_value, id: lastRow.id }) : null,
  }
}

// Runs one step. changeRow answers whether the request was in the state the step starts from.
async function runStep({ businessId, user, actionRequestId, step, conflictMessage, realtimePublisher }, changeRow) {
  const actionRequest = await runInTransaction(async (client) => {
    const isChanged = await changeRow(client)
    const row = await findActionRequest(client, { businessId, actionRequestId })
    if (!row) {
      throw new NotFoundError(NOT_FOUND_MESSAGE)
    }
    if (!isChanged) {
      throw new ConflictError(conflictMessage)
    }
    const changed = toPublicActionRequest(row)
    await recordStep(client, { businessId, actionRequest: changed, step, user })
    return changed
  })
  const requesterId = actionRequest.requestedBy?.id
  const isRequesterTold = step !== 'completed' && requesterId && requesterId !== user.id
  realtimePublisher.publish([
    buildChangedEvent(businessId, actionRequest),
    ...(isRequesterTold
      ? [buildActionRequestNotice({ businessId, actionRequest, kind: `action_${step}`, recipientUserId: requesterId, actorUserId: user.id })]
      : []),
  ])
  return actionRequest
}

// decision: approved or rejected. Owners and admins only (the route checks it).
export async function decideOnActionRequest({ decision, note, ...context }) {
  const { businessId, user, actionRequestId } = context
  return runStep({ ...context, step: decision, conflictMessage: ALREADY_DECIDED_MESSAGE }, (client) =>
    decideActionRequest(client, { businessId, actionRequestId, status: decision, userId: user.id, note }),
  )
}

export async function markActionRequestDone(context) {
  const { businessId, user, actionRequestId } = context
  return runStep({ ...context, step: 'completed', conflictMessage: NOT_APPROVED_MESSAGE }, (client) =>
    completeActionRequest(client, { businessId, actionRequestId, userId: user.id }),
  )
}
