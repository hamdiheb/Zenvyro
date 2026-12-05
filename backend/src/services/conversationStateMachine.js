// The conversation state machine (#43). Pure rules, no database: the services call these under the
// conversation's row lock and then write the change and its events in the same transaction.
//
// Two separate fields:
//   mode    ai | human. Who owns the next reply. Changed only by the commands below, never by PATCH.
//   status  open | pending | escalated | resolved. Where the conversation stands.
//
// Moves (who triggers them):
//   staff PATCH status       the STAFF_STATUS_TRANSITIONS table. Escalating also moves the mode to human.
//   takeover (staff)         mode human, assigned to the caller. Queued AI jobs are cancelled.
//   hand-to-ai (staff)       mode ai. Open drafts are discarded. An escalated conversation goes back to open.
//   staff reply              escalated -> open.
//   customer message         resolved -> open in the business default mode; pending -> open (#47).

export const AI_MODE = 'ai'
export const HUMAN_MODE = 'human'
export const OPEN_STATUS = 'open'
export const PENDING_STATUS = 'pending'
export const ESCALATED_STATUS = 'escalated'
export const RESOLVED_STATUS = 'resolved'

// The queues that do work for the AI on a conversation. A takeover (or anything else that moves the conversation
// to human mode or resolves it) cancels their queued jobs.
export const AUTOPILOT_REPLY_QUEUE_NAME = 'autopilot_reply'
export const AI_REPLY_QUEUE_NAMES = [AUTOPILOT_REPLY_QUEUE_NAME]

// What a staff member may set with PATCH { status }, from each status. A move to the same status is a no-op.
// A resolved conversation can only be reopened.
const STAFF_STATUS_TRANSITIONS = {
  [OPEN_STATUS]: [PENDING_STATUS, ESCALATED_STATUS, RESOLVED_STATUS],
  [PENDING_STATUS]: [OPEN_STATUS, ESCALATED_STATUS, RESOLVED_STATUS],
  [ESCALATED_STATUS]: [OPEN_STATUS, PENDING_STATUS, RESOLVED_STATUS],
  [RESOLVED_STATUS]: [OPEN_STATUS],
}

export function isStaffStatusTransitionAllowed(fromStatus, toStatus) {
  return fromStatus === toStatus || (STAFF_STATUS_TRANSITIONS[fromStatus] ?? []).includes(toStatus)
}

export function invalidTransitionMessage(fromStatus, toStatus) {
  return `A conversation cannot move from ${fromStatus} to ${toStatus}.`
}

// The status a new message moves the conversation to, or null to leave it as it is.
// senderType is 'customer' or 'agent' (staff).
export function statusAfterMessage({ senderType, status }) {
  if (senderType === 'customer' && (status === RESOLVED_STATUS || status === PENDING_STATUS)) {
    return OPEN_STATUS
  }
  if (senderType === 'agent' && status === ESCALATED_STATUS) {
    return OPEN_STATUS
  }
  return null
}

// Q8: any staff member may hand back unless the business restricts it to owners and admins.
export function canHandBackToAi({ handBackPolicy, isStaffManager }) {
  return handBackPolicy !== 'managers_only' || isStaffManager
}
