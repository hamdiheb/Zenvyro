// One sentence for each audit event (#211). The log keeps ids and small facts, so the people in it are named from the
// team list: nameFor(userId) gives '' for someone it does not know (a removed team member).
const ROLE_LABELS = { owner: 'owner', admin: 'admin', agent: 'agent' }

function roleText(role) {
  return ROLE_LABELS[role] ?? 'team member'
}

function withArticle(text) {
  return `${/^[aeiou]/.test(text) ? 'an' : 'a'} ${text}`
}

const actionNoun = (event) => ({ refund: 'a refund', cancellation: 'a cancellation' })[event.details.kind] ?? 'a request'

const SENTENCES = {
  'auth.signed_in': () => 'signed in',
  'auth.password_changed': () => 'changed their password',
  'auth.password_reset': () => 'reset their password with an emailed link',
  'auth.email_changed': () => 'changed their sign-in email',
  'auth.two_step_enabled': () => 'turned on two-step sign-in',
  'auth.two_step_disabled': () => 'turned off two-step sign-in',
  'auth.recovery_codes_renewed': () => 'created new recovery codes',
  'team.invitation_sent': (event) => `invited ${withArticle(roleText(event.details.role))} to the team`,
  'team.invitation_cancelled': () => 'cancelled an invitation',
  'team.invitation_accepted': (event) => `joined the team as ${withArticle(roleText(event.details.role))}`,
  'team.role_changed': (event, nameFor) =>
    `changed the role of ${nameFor(event.targetId) || 'a team member'} from ${roleText(event.details.previousRole)} to ${roleText(event.details.newRole)}`,
  'team.member_removed': (event, nameFor) => `removed ${nameFor(event.targetId) || 'a team member'} from the team`,
  'team.ownership_transferred': (event, nameFor) => `made ${nameFor(event.targetId) || 'a team member'} the owner`,
  'business.updated': (event) => {
    const labels = { name: 'the business name', allowedWidgetOrigins: 'the allowed websites', privacyNoticeUrl: 'the privacy notice' }
    const fields = (event.details.fields ?? []).map((field) => labels[field] ?? field)
    return fields.length > 0 ? `changed ${fields.join(' and ')}` : 'changed the business settings'
  },
  'business.widget_key_rotated': () => 'replaced the widget key',
  'business.routing_changed': () => 'changed automatic assignment',
  'action_request.requested': (event) => (event.details.kind === 'other' ? 'made a request' : `asked for ${actionNoun(event)}`),
  'action_request.approved': (event) => `approved ${actionNoun(event)}`,
  'action_request.rejected': (event) => `rejected ${actionNoun(event)}`,
  'action_request.completed': (event) => `marked ${actionNoun(event)} as done`,
  'customer.blocked': () => 'blocked a customer',
  'customer.unblocked': () => 'unblocked a customer',
  'integration.shop_connected': (event) => `connected the online shop ${event.details.shopDomain ?? ''}`.trim(),
  'integration.shop_updated': (event) => `updated the online shop connection ${event.details.shopDomain ?? ''}`.trim(),
  'integration.shop_disconnected': () => 'disconnected the online shop',
  'integration.api_key_created': () => 'created an API key',
  'integration.api_key_deleted': () => 'deleted an API key',
  'integration.webhook_created': (event) => `created a webhook to ${event.details.host ?? 'a website'}`,
  'integration.webhook_changed': (event) =>
    `changed the webhook to ${event.details.host ?? 'a website'}, now ${event.details.isEnabled ? 'on' : 'off'}`,
  'integration.webhook_deleted': () => 'deleted a webhook',
  'widget.settings_changed': () => 'changed the look and availability of the chat',
  'ai.settings_changed': () => 'changed the AI settings',
  'ai.settings_restored': (event) => `restored version ${event.details.restoredVersionNumber} of the rules and AI settings`,
}

export function describeAuditEvent(event, nameFor) {
  const sentence = SENTENCES[event.action]
  return sentence ? sentence(event, nameFor) : event.action
}

export function describeAuditActor(event) {
  if (!event.actor) {
    return 'Nobody signed in'
  }
  return event.actor.name || 'Former team member'
}
