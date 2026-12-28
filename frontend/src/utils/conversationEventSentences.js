// Turns an audit event (GET /api/conversations/:id/events) into one plain sentence for the Activity card.
const STATUS_LABELS = { open: 'open', pending: 'pending', escalated: 'escalated', resolved: 'resolved' }
const ACTION_NOUNS = { refund: 'a refund', cancellation: 'a cancellation', other: 'a request' }
const MODE_LABELS = { ai: 'AI Autopilot', human: 'Human Copilot' }

function describeActor(event, nameFor) {
  if (event.actorType === 'ai') {
    return 'Zenvyro AI'
  }
  if (event.actorType === 'customer') {
    return 'The customer'
  }
  if (event.actorType === 'system') {
    return 'Zenvyro'
  }
  return nameFor(event.actorUserId) || 'A teammate'
}

export function describeConversationEvent(event, nameFor) {
  const actorName = describeActor(event, nameFor)
  const details = event.details || {}
  const actionNoun = ACTION_NOUNS[details.kind] ?? ACTION_NOUNS.other

  switch (event.type) {
    case 'status_changed':
      return `Status: ${STATUS_LABELS[details.previousStatus] || details.previousStatus} to ${STATUS_LABELS[details.newStatus] || details.newStatus}`
    case 'escalated':
      return details.escalationReason
        ? `${actorName} escalated the conversation: ${details.escalationReason}`
        : `${actorName} escalated the conversation`
    case 'mode_changed':
      return describeModeChange(details, actorName)
    case 'assigned':
      return describeAssignment(event, details, actorName, nameFor)
    case 'team_changed':
      return describeTeamChange(details, actorName)
    case 'action_requested':
      return details.kind === 'other' ? `${actorName} made a request` : `${actorName} asked for ${actionNoun}`
    case 'action_approved':
      return `${actorName} approved ${actionNoun}`
    case 'action_rejected':
      return `${actorName} rejected ${actionNoun}`
    case 'action_completed':
      return `${actorName} marked ${actionNoun} as done`
    case 'draft_sent':
      return `${actorName} approved a draft and sent it`
    case 'review_bypassed':
      return `${actorName} sent a reply without review`
    case 'csat_rated':
      return `${actorName} rated the conversation ${details.score} of 5`
    default:
      return `${actorName} updated the conversation`
  }
}

function describeModeChange(details, actorName) {
  switch (details.reason) {
    case 'takeover':
      return `${actorName} took over`
    case 'hand_back':
      return `${actorName} handed the conversation back to the AI`
    case 'escalation':
      return 'Switched to Human Copilot because it was escalated'
    case 'ai_handoff':
      return details.escalationReason
        ? `${actorName} handed the conversation to a person: ${details.escalationReason}`
        : `${actorName} handed the conversation to a person`
    case 'reopen':
      return `Reopened in ${MODE_LABELS[details.newMode] || details.newMode}`
    case 'customer_message':
      return `The customer wrote again: switched to ${MODE_LABELS[details.newMode] || details.newMode}`
    default:
      return `Mode changed to ${MODE_LABELS[details.newMode] || details.newMode}`
  }
}

function describeTeamChange(details, actorName) {
  if (!details.newTeamId) {
    return `${actorName} took it off its team`
  }
  return details.previousTeamId ? `${actorName} moved it to another team` : `${actorName} gave it to a team`
}

function describeAssignment(event, details, actorName, nameFor) {
  if (!details.newAssigneeId) {
    return `${actorName} unassigned the conversation`
  }
  if (details.isAutomatic) {
    return `Assigned automatically to ${nameFor(details.newAssigneeId) || 'a teammate'}`
  }
  if (details.newAssigneeId === event.actorUserId) {
    return `${actorName} assigned it to themselves`
  }
  return `${actorName} assigned it to ${nameFor(details.newAssigneeId) || 'a teammate'}`
}
