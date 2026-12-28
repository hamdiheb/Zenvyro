// The allowed values for conversation columns. Validators and the repository both read these.
export const AI_MODE = 'ai'
export const HUMAN_MODE = 'human'
export const CONVERSATION_MODES = [AI_MODE, HUMAN_MODE]
export const OPEN_STATUS = 'open'
export const PENDING_STATUS = 'pending'
export const ESCALATED_STATUS = 'escalated'
export const RESOLVED_STATUS = 'resolved'
export const CONVERSATION_STATUSES = [OPEN_STATUS, PENDING_STATUS, RESOLVED_STATUS, ESCALATED_STATUS]
export const CONVERSATION_LIST_VIEWS = ['all', 'mine', 'unassigned']
export const MESSAGE_BODY_MAXIMUM_LENGTH = 5000
export const INTERNAL_NOTE_BODY_MAXIMUM_LENGTH = 5000
// Matches the CHECK on conversations.escalation_reason (#43).
export const ESCALATION_REASON_MAXIMUM_LENGTH = 500
