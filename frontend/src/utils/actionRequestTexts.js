import { formatEuropeanDateTime } from './dateFormatting.js'

// The words of an action request (#236).
export const ACTION_REQUEST_KIND_LABELS = { refund: 'Refund', cancellation: 'Cancellation', other: 'Other request' }

// "Refund for order #1001".
export function describeActionRequest({ kind, orderName }) {
  const label = ACTION_REQUEST_KIND_LABELS[kind] ?? ACTION_REQUEST_KIND_LABELS.other
  return orderName ? `${label} for order ${orderName}` : label
}

const nameOf = (person) => person?.name || 'a former team member'

// Who did what so far, one sentence per step.
export function describeActionRequestSteps({ isRequestedByAi, requestedBy, createdAt, status, decidedBy, decidedAt, completedBy, completedAt }) {
  const steps = [`Asked by ${isRequestedByAi ? 'the AI' : nameOf(requestedBy)}, ${formatEuropeanDateTime(createdAt)}`]
  if (decidedAt) {
    steps.push(`${status === 'rejected' ? 'Rejected' : 'Approved'} by ${nameOf(decidedBy)}, ${formatEuropeanDateTime(decidedAt)}`)
  }
  if (completedAt) {
    steps.push(`Done by ${nameOf(completedBy)}, ${formatEuropeanDateTime(completedAt)}`)
  }
  return steps
}
