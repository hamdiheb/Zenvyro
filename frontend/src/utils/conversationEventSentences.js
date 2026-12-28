import { t } from '../i18n/staffTexts.js'

// Turns an audit event (GET /api/conversations/:id/events) into one plain sentence for the Activity card.
const STATUS_LABELS = { open: t('open'), pending: t('pending'), escalated: t('escalated'), resolved: t('resolved') }
const ACTION_NOUNS = { refund: t('a refund'), cancellation: t('a cancellation'), other: t('a request') }
const MODE_LABELS = { ai: t('AI Autopilot'), human: t('Human Copilot') }

function describeActor(event, nameFor) {
  if (event.actorType === 'ai') {
    return t('Zenvyro AI')
  }
  if (event.actorType === 'customer') {
    return t('The customer')
  }
  if (event.actorType === 'system') {
    return t('Zenvyro')
  }
  return nameFor(event.actorUserId) || t('A teammate')
}

export function describeConversationEvent(event, nameFor) {
  const actorName = describeActor(event, nameFor)
  const details = event.details || {}
  const actionNoun = ACTION_NOUNS[details.kind] ?? ACTION_NOUNS.other

  switch (event.type) {
    case 'status_changed':
      return t('Status: {{value}} to {{value2}}', { value: STATUS_LABELS[details.previousStatus] || details.previousStatus, value2: STATUS_LABELS[details.newStatus] || details.newStatus })
    case 'escalated':
      return details.escalationReason
        ? t('{{actorName}} escalated the conversation: {{escalationReason}}', { actorName, escalationReason: details.escalationReason })
        : t('{{actorName}} escalated the conversation', { actorName })
    case 'mode_changed':
      return describeModeChange(details, actorName)
    case 'assigned':
      return describeAssignment(event, details, actorName, nameFor)
    case 'team_changed':
      return describeTeamChange(details, actorName)
    case 'action_requested':
      return details.kind === 'other' ? t('{{actorName}} made a request', { actorName }) : t('{{actorName}} asked for {{actionNoun}}', { actorName, actionNoun })
    case 'action_approved':
      return t('{{actorName}} approved {{actionNoun}}', { actorName, actionNoun })
    case 'action_rejected':
      return t('{{actorName}} rejected {{actionNoun}}', { actorName, actionNoun })
    case 'action_completed':
      return t('{{actorName}} marked {{actionNoun}} as done', { actorName, actionNoun })
    case 'draft_sent':
      return t('{{actorName}} approved a draft and sent it', { actorName })
    case 'review_bypassed':
      return t('{{actorName}} sent a reply without review', { actorName })
    case 'csat_rated':
      return t('{{actorName}} rated the conversation {{score}} of 5', { actorName, score: details.score })
    default:
      return t('{{actorName}} updated the conversation', { actorName })
  }
}

function describeModeChange(details, actorName) {
  switch (details.reason) {
    case 'takeover':
      return t('{{actorName}} took over', { actorName })
    case 'hand_back':
      return t('{{actorName}} handed the conversation back to the AI', { actorName })
    case 'escalation':
      return t('Switched to Human Copilot because it was escalated')
    case 'ai_handoff':
      return details.escalationReason
        ? t('{{actorName}} handed the conversation to a person: {{escalationReason}}', { actorName, escalationReason: details.escalationReason })
        : t('{{actorName}} handed the conversation to a person', { actorName })
    case 'reopen':
      return t('Reopened in {{value}}', { value: MODE_LABELS[details.newMode] || details.newMode })
    case 'customer_message':
      return t('The customer wrote again: switched to {{value}}', { value: MODE_LABELS[details.newMode] || details.newMode })
    default:
      return t('Mode changed to {{value}}', { value: MODE_LABELS[details.newMode] || details.newMode })
  }
}

function describeTeamChange(details, actorName) {
  if (!details.newTeamId) {
    return t('{{actorName}} took it off its team', { actorName })
  }
  return details.previousTeamId ? t('{{actorName}} moved it to another team', { actorName }) : t('{{actorName}} gave it to a team', { actorName })
}

function describeAssignment(event, details, actorName, nameFor) {
  if (!details.newAssigneeId) {
    return t('{{actorName}} unassigned the conversation', { actorName })
  }
  if (details.isAutomatic) {
    return t('Assigned automatically to {{name}}', { name: nameFor(details.newAssigneeId) || t('a teammate') })
  }
  if (details.newAssigneeId === event.actorUserId) {
    return t('{{actorName}} assigned it to themselves', { actorName })
  }
  return t('{{actorName}} assigned it to {{name}}', { actorName, name: nameFor(details.newAssigneeId) || t('a teammate') })
}
