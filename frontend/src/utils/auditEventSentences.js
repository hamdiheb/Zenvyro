import { t } from '../i18n/staffTexts.js'
import { ROLES_WITH_ARTICLE } from './staffRoles.js'

// One sentence for each audit event (#211). The log keeps ids and small facts, so the people in it are named from the
// team list: nameFor(userId) gives '' for someone it does not know (a removed team member).
const ROLE_NAMES = { owner: t('owner'), admin: t('admin'), agent: t('agent') }

const roleName = (role) => ROLE_NAMES[role] ?? t('team member')
const roleWithArticle = (role) => ROLES_WITH_ARTICLE[role] ?? t('a team member')

const personName = (event, nameFor) => nameFor(event.targetId) || t('a team member')

const actionNoun = (event) => ({ refund: t('a refund'), cancellation: t('a cancellation') })[event.details.kind] ?? t('a request')

const SENTENCES = {
  'auth.signed_in': () => t('signed in'),
  'auth.password_changed': () => t('changed their password'),
  'auth.password_reset': () => t('reset their password with an emailed link'),
  'auth.email_changed': () => t('changed their sign-in email'),
  'auth.two_step_enabled': () => t('turned on two-step sign-in'),
  'auth.two_step_disabled': () => t('turned off two-step sign-in'),
  'auth.recovery_codes_renewed': () => t('created new recovery codes'),
  'team.invitation_sent': (event) => t('invited {{role}} to the team', { role: roleWithArticle(event.details.role) }),
  'team.invitation_cancelled': () => t('cancelled an invitation'),
  'team.invitation_accepted': (event) => t('joined the team as {{role}}', { role: roleWithArticle(event.details.role) }),
  'team.role_changed': (event, nameFor) =>
    t('changed the role of {{name}} from {{previousRole}} to {{newRole}}', {
      name: personName(event, nameFor),
      previousRole: roleName(event.details.previousRole),
      newRole: roleName(event.details.newRole),
    }),
  'team.member_removed': (event, nameFor) => t('removed {{name}} from the team', { name: personName(event, nameFor) }),
  'team.ownership_transferred': (event, nameFor) => t('made {{name}} the owner', { name: personName(event, nameFor) }),
  'business.updated': (event) => {
    const labels = { name: t('the business name'), allowedWidgetOrigins: t('the allowed websites'), privacyNoticeUrl: t('the privacy notice') }
    const fields = (event.details.fields ?? []).map((field) => labels[field] ?? field)
    return fields.length > 0 ? t('changed {{value}}', { value: fields.join(` ${t('and')} `) }) : t('changed the business settings')
  },
  'business.widget_key_rotated': () => t('replaced the widget key'),
  'business.routing_changed': () => t('changed automatic assignment'),
  'action_request.requested': (event) => (event.details.kind === 'other' ? t('made a request') : t('asked for {{event}}', { event: actionNoun(event) })),
  'action_request.approved': (event) => t('approved {{event}}', { event: actionNoun(event) }),
  'action_request.rejected': (event) => t('rejected {{event}}', { event: actionNoun(event) }),
  'action_request.completed': (event) => t('marked {{event}} as done', { event: actionNoun(event) }),
  'customer.blocked': () => t('blocked a customer'),
  'customer.unblocked': () => t('unblocked a customer'),
  'integration.shop_connected': (event) => t('connected the online shop {{value}}', { value: event.details.shopDomain ?? '' }).trim(),
  'integration.shop_updated': (event) => t('updated the online shop connection {{value}}', { value: event.details.shopDomain ?? '' }).trim(),
  'integration.shop_disconnected': () => t('disconnected the online shop'),
  'integration.api_key_created': () => t('created an API key'),
  'integration.api_key_deleted': () => t('deleted an API key'),
  'integration.webhook_created': (event) => t('created a webhook to {{host}}', { host: event.details.host ?? t('a website') }),
  'integration.webhook_changed': (event) =>
    event.details.isEnabled
      ? t('changed the webhook to {{host}}, now on', { host: event.details.host ?? t('a website') })
      : t('changed the webhook to {{host}}, now off', { host: event.details.host ?? t('a website') }),
  'integration.webhook_deleted': () => t('deleted a webhook'),
  'widget.settings_changed': () => t('changed the look and availability of the chat'),
  'ai.settings_changed': () => t('changed the AI settings'),
  'ai.settings_restored': (event) => t('restored version {{restoredVersionNumber}} of the rules and AI settings', { restoredVersionNumber: event.details.restoredVersionNumber }),
}

export function describeAuditEvent(event, nameFor) {
  const sentence = SENTENCES[event.action]
  return sentence ? sentence(event, nameFor) : event.action
}

export function describeAuditActor(event) {
  if (!event.actor) {
    return t('Nobody signed in')
  }
  return event.actor.name || t('Former team member')
}
