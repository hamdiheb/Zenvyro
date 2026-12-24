// The allowed values for conversation columns. Validators and the repository both read these.
export const CONVERSATION_STATUSES = ['open', 'pending', 'resolved', 'escalated']
export const CONVERSATION_MODES = ['ai', 'human']
export const CONVERSATION_LIST_VIEWS = ['all', 'mine', 'unassigned']
export const RESOLVED_CONVERSATION_STATUS = 'resolved'
export const MESSAGE_BODY_MAXIMUM_LENGTH = 5000
export const INTERNAL_NOTE_BODY_MAXIMUM_LENGTH = 5000
// Matches the CHECK on conversations.escalation_reason (#43).
export const ESCALATION_REASON_MAXIMUM_LENGTH = 500
