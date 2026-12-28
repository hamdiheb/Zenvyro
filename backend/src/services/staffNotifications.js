import { HUMAN_MODE } from '../utils/conversationValues.js'

// The live notices for staff (#224), as events for the realtime publisher. Every notice goes to staff rooms only, and never
// to the person who caused it. What a person wants to see is their own setting, applied by their browser.
//   conversation_started   a visitor started a conversation that a person must answer
//   needs_person           a conversation was escalated, or the AI handed it over. To the assignee, or to everyone
//   assigned               a colleague, or the automatic assignment (#230), gave it to the recipient
//   action_requested       someone, or the AI, asked for a refund or the like (#236). To everyone
//   action_approved, action_rejected   the answer, to the person who asked

function buildNotice({ businessId, conversation, kind, recipientUserId = null, actorUserId = null }) {
  return {
    type: 'staff.notified',
    businessId,
    recipientUserId,
    actorUserId,
    notification: { kind, conversationId: conversation.id, customerName: conversation.customerName },
  }
}

// conversation: its public shape after the visitor's first message. In AI mode nobody needs to act: the AI answers.
export function buildNewConversationNotices({ businessId, conversation }) {
  if (conversation.mode !== HUMAN_MODE) {
    return []
  }
  const { assignedAgentId } = conversation
  return [
    assignedAgentId
      ? buildNotice({ businessId, conversation, kind: 'assigned', recipientUserId: assignedAgentId })
      : buildNotice({ businessId, conversation, kind: 'conversation_started' }),
  ]
}

// conversation: its public shape after the change. actorUserId: the staff member who made it, or null.
export function buildTransitionNotices({ businessId, conversation, actorUserId, needsPerson, isAssigneeChanged }) {
  const { assignedAgentId } = conversation
  const isForSomeoneElse = assignedAgentId !== null && assignedAgentId !== actorUserId
  const context = { businessId, conversation, recipientUserId: assignedAgentId, actorUserId }
  const notices = []
  if (isAssigneeChanged && isForSomeoneElse) {
    notices.push(buildNotice({ ...context, kind: 'assigned' }))
  }
  if (needsPerson && (assignedAgentId === null || isForSomeoneElse)) {
    notices.push(buildNotice({ ...context, kind: 'needs_person' }))
  }
  return notices
}

export function buildActionRequestNotice({ businessId, actionRequest, ...notice }) {
  const conversation = { id: actionRequest.conversationId, customerName: actionRequest.customerName }
  return buildNotice({ businessId, conversation, ...notice })
}
