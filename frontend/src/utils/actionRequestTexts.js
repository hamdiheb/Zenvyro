import { t } from '../i18n/staffTexts.js'
import { formatEuropeanDateTime } from './dateFormatting.js'

// The words of an action request (#236).
export const ACTION_REQUEST_KIND_LABELS = { refund: t('Refund'), cancellation: t('Cancellation'), other: t('Other request') }

// "Refund for order #1001".
export function describeActionRequest({ kind, orderName }) {
  const label = ACTION_REQUEST_KIND_LABELS[kind] ?? ACTION_REQUEST_KIND_LABELS.other
  return orderName ? t('{{label}} for order {{orderName}}', { label, orderName }) : label
}

const nameOf = (person) => person?.name || t('a former team member')

// Who did what so far, one sentence per step.
export function describeActionRequestSteps({ isRequestedByAi, requestedBy, createdAt, status, decidedBy, decidedAt, completedBy, completedAt }) {
  const steps = [t('Asked by {{name}}, {{date}}', { name: isRequestedByAi ? t('the AI') : nameOf(requestedBy), date: formatEuropeanDateTime(createdAt) })]
  if (decidedAt) {
    const decision = { name: nameOf(decidedBy), date: formatEuropeanDateTime(decidedAt) }
    steps.push(status === 'rejected' ? t('Rejected by {{name}}, {{date}}', decision) : t('Approved by {{name}}, {{date}}', decision))
  }
  if (completedAt) {
    steps.push(t('Done by {{completedBy}}, {{completedAt}}', { completedBy: nameOf(completedBy), completedAt: formatEuropeanDateTime(completedAt) }))
  }
  return steps
}
