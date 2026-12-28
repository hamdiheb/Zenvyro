import { NotFoundError } from '../shared/errors.js'
import { DEFAULT_AI_SETTINGS } from '../utils/businessConfigValues.js'
import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'
import { findConversationForBusiness, updateConversationState } from '../repositories/conversationsRepository.js'
import { findAiSettingsForBusiness } from '../repositories/businessConfigRepository.js'
import { discardActiveDrafts } from '../repositories/messageDraftsRepository.js'
import { insertConversationEvent } from '../repositories/conversationEventsRepository.js'
import { enqueueEscalationEmail } from '../jobs/escalationEmailJob.js'
import { cancelQueuedJobs } from '../jobs/jobQueue.js'
import { toPublicConversation } from './conversationViews.js'
import { chooseAssignee, recordAutomaticAssignment } from './conversationRoutingService.js'
import { emitConversationWebhook } from './webhooksService.js'
import { buildTransitionNotices } from './staffNotifications.js'
import {
  AI_MODE,
  AI_REPLY_QUEUE_NAMES,
  ESCALATED_STATUS,
  HUMAN_MODE,
  RESOLVED_STATUS,
} from './conversationStateMachine.js'

// The one place that writes a conversation's mode, status or assignee (#43). Every caller (PATCH, takeover,
// hand-to-ai, a new message, draft approval, later the autopilot) locks the conversation row first, decides the
// target with conversationStateMachine.js, then calls applyConversationTransition in the same transaction.
// It writes the new state, its side effects and one conversation_events row per change, so the change and its
// audit commit together or not at all.

const WEBHOOK_EVENT_BY_STATUS = { [ESCALATED_STATUS]: 'conversation.escalated', [RESOLVED_STATUS]: 'conversation.resolved' }

export function isStaffManager(user) {
  return STAFF_MANAGER_ROLES.includes(user?.role)
}

// The business's AI settings that the state machine reads, with the defaults for a business that saved none.
export async function readConversationPolicies(client, { businessId }) {
  const settingsRow = await findAiSettingsForBusiness(client, { businessId })
  return {
    defaultMode: settingsRow?.default_mode ?? DEFAULT_AI_SETTINGS.defaultMode,
    handBackPolicy: settingsRow?.hand_back_policy ?? DEFAULT_AI_SETTINGS.handBackPolicy,
  }
}

// lockedConversationRow   the row from lockConversationForBusiness (status, mode, assigned_agent_id, team_id).
// target                  { status, mode, assignedAgentId, teamId }. Leave a field out to keep it.
// actor                   { type: 'agent' | 'ai' | 'system' | 'customer', userId }. userId only for staff.
// reason                  why it happened, stored on the mode_changed event: takeover, hand_back, escalation,
//                         ai_handoff (the autopilot handed over, #44), reopen, ... (snake_case).
// escalationReason        free text kept on the conversation when it becomes escalated.
// escalationCode          the autopilot's stable code for it (#215), and escalationKeyword the keyword rule that matched.
//                         Both only go into the event, for the analytics.
// shouldCancelAiJobs      cancel queued AI jobs even if the mode does not change (takeover asks for it).
//
// canAssignAutomatically  false keeps the conversation unassigned: a person asked for exactly that (#230). Otherwise one that
//                         needs a person, was reopened by the customer or got a new team goes to the next in turn.
//
// Returns { isChanged, conversation, events } where events are the realtime events to publish after COMMIT, with the
// notices for staff (#224) among them. When nothing changes nothing is written and no event is recorded.
export async function applyConversationTransition(client, transition) {
  const { isChanged, buildNotices } = await writeConversationTransition(client, transition)
  if (!isChanged) {
    return { isChanged, conversation: null, events: [] }
  }
  const { businessId, lockedConversationRow } = transition
  const conversationRow = await findConversationForBusiness(client, { businessId, conversationId: lockedConversationRow.id })
  const conversation = toPublicConversation(conversationRow)
  return {
    isChanged,
    conversation,
    events: [{ type: 'conversation.updated', businessId, conversation }, ...buildNotices(conversation)],
  }
}

// The same change without reading the conversation back, for a caller that writes more in this transaction and reads it
// once at the end (#186): that read is the heaviest query here, and the row is locked meanwhile.
// Returns { isChanged, buildNotices(conversation) }: the notices for staff, from the conversation the caller has read.
export async function writeConversationTransition(
  client,
  {
    businessId,
    lockedConversationRow,
    target,
    actor,
    reason,
    escalationReason = null,
    escalationCode = null,
    escalationKeyword = null,
    shouldCancelAiJobs = false,
    canAssignAutomatically = true,
  },
) {
  const conversationId = lockedConversationRow.id
  const before = {
    status: lockedConversationRow.status,
    mode: lockedConversationRow.mode,
    assignedAgentId: lockedConversationRow.assigned_agent_id,
    teamId: lockedConversationRow.team_id,
  }
  const after = {
    status: target.status ?? before.status,
    mode: target.mode ?? before.mode,
    assignedAgentId: target.assignedAgentId === undefined ? before.assignedAgentId : target.assignedAgentId,
    teamId: target.teamId === undefined ? before.teamId : target.teamId,
  }
  const isStatusChanged = after.status !== before.status
  const isModeChanged = after.mode !== before.mode
  const isTeamChanged = after.teamId !== before.teamId
  const isAssigneeChanged = after.assignedAgentId !== before.assignedAgentId

  // AI work queued for this conversation is pointless once a human owns it or it is resolved.
  let cancelledAiJobCount = 0
  const isAiNoLongerReplying = (isModeChanged && after.mode === HUMAN_MODE) || (isStatusChanged && after.status === RESOLVED_STATUS)
  if (shouldCancelAiJobs || isAiNoLongerReplying) {
    cancelledAiJobCount = await cancelQueuedJobs(client, {
      businessId,
      queueNames: AI_REPLY_QUEUE_NAMES,
      payloadContains: { conversationId },
    })
  }

  if (!isStatusChanged && !isModeChanged && !isAssigneeChanged && !isTeamChanged) {
    return { isChanged: false, buildNotices: () => [] }
  }

  const needsPerson =
    (isStatusChanged && after.status === ESCALATED_STATUS) ||
    (isModeChanged && after.mode === HUMAN_MODE && actor.type === 'ai')
  const isReopenedByCustomer = isStatusChanged && before.status === RESOLVED_STATUS && actor.type === 'customer'
  const isWaitingForPerson = after.assignedAgentId === null && after.mode === HUMAN_MODE && after.status !== RESOLVED_STATUS
  const automaticChoice =
    canAssignAutomatically && isWaitingForPerson && (needsPerson || isReopenedByCustomer || (isTeamChanged && after.teamId !== null))
      ? await chooseAssignee(client, {
          businessId,
          teamId: after.teamId,
          // The person who asks for help is not the help.
          excludedUserId: needsPerson ? (actor.userId ?? null) : null,
        })
      : null
  const automaticAssigneeId = automaticChoice?.assignedAgentId ?? null

  await updateConversationState(client, {
    businessId,
    conversationId,
    status: after.status,
    mode: after.mode,
    assignedAgentId: automaticAssigneeId ?? after.assignedAgentId,
    teamId: automaticChoice?.teamId ?? after.teamId,
    escalationReason,
  })

  // Open drafts can no longer be sent once the AI owns the conversation or it is resolved (#42). The caller
  // holds the conversation's row lock, so an approve cannot slip in between.
  const draftDiscardReason = isModeChanged && after.mode === AI_MODE
    ? 'mode_changed'
    : isStatusChanged && after.status === RESOLVED_STATUS ? 'conversation_resolved' : null
  const discardedDraftRows = draftDiscardReason
    ? await discardActiveDrafts(client, { businessId, conversationId, reason: draftDiscardReason })
    : []

  const escalationExtras = {
    ...(escalationCode ? { escalationCode } : {}),
    ...(escalationKeyword ? { escalationKeyword } : {}),
  }
  const recordEvent = (eventType, details) =>
    insertConversationEvent(client, {
      businessId,
      conversationId,
      eventType,
      actorType: actor.type,
      actorUserId: actor.userId ?? null,
      details,
    })

  if (isStatusChanged) {
    if (after.status === ESCALATED_STATUS) {
      await recordEvent('escalated', { previousStatus: before.status, escalationReason, ...escalationExtras })
    } else {
      await recordEvent('status_changed', { previousStatus: before.status, newStatus: after.status })
    }
  }
  if (isModeChanged) {
    await recordEvent('mode_changed', {
      previousMode: before.mode,
      newMode: after.mode,
      reason,
      // A hand-over that does not escalate (switch_to_human, #44) has no escalated event, so the reason goes here.
      ...(escalationReason && after.status !== ESCALATED_STATUS ? { escalationReason, ...escalationExtras } : {}),
      cancelledAiJobCount,
      discardedDraftIds: discardedDraftRows.map((row) => row.id),
    })
  }
  if (isAssigneeChanged) {
    await recordEvent('assigned', {
      previousAssigneeId: before.assignedAgentId,
      newAssigneeId: after.assignedAgentId,
    })
  }
  if (isTeamChanged) {
    await recordEvent('team_changed', { previousTeamId: before.teamId, newTeamId: after.teamId })
  }
  if (automaticAssigneeId) {
    await recordAutomaticAssignment(client, { businessId, conversationId, assignedAgentId: automaticAssigneeId })
  }

  // The workspace's own systems hear about these two (#240).
  if (isStatusChanged && WEBHOOK_EVENT_BY_STATUS[after.status]) {
    await emitConversationWebhook(client, { businessId, conversationId, eventType: WEBHOOK_EVENT_BY_STATUS[after.status] })
  }

  if (needsPerson) {
    await enqueueEscalationEmail(client, { businessId, conversationId, actorUserId: actor.userId ?? null })
  }
  return {
    isChanged: true,
    buildNotices: (conversation) =>
      buildTransitionNotices({
        businessId,
        conversation,
        // Someone who got it automatically is told, even when their own action led to it.
        actorUserId: automaticAssigneeId ? null : (actor.userId ?? null),
        // "Needs a person" already goes to the person who got it: one notice is enough.
        isAssigneeChanged: isAssigneeChanged || (automaticAssigneeId !== null && !needsPerson),
        needsPerson,
      }),
  }
}

export function assertConversationFound(lockedConversationRow) {
  if (!lockedConversationRow) {
    throw new NotFoundError('Conversation not found.')
  }
}
