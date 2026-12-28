// The names of the background job queues, as stored in jobs.queue_name. Their handlers are in jobHandlers.js.
export const DRAFT_REVIEW_QUEUE_NAME = 'draft_review'
export const AUTOPILOT_REPLY_QUEUE_NAME = 'autopilot_reply'
export const HANDOFF_SUMMARY_QUEUE_NAME = 'handoff_summary'
export const ESCALATION_EMAIL_QUEUE_NAME = 'escalation_email'
export const REPLY_EMAIL_QUEUE_NAME = 'reply_email'
export const EMAIL_DELIVERY_QUEUE_NAME = 'email_delivery'
export const WEBHOOK_DELIVERY_QUEUE_NAME = 'webhook_delivery'
export const WORKSPACE_DELETION_QUEUE_NAME = 'workspace_deletion'
export const MAINTENANCE_QUEUE_NAME = 'maintenance'

// The queues that do work for the AI on a conversation. A takeover (or anything else that moves the conversation
// to human mode or resolves it) cancels their queued jobs.
export const AI_REPLY_QUEUE_NAMES = [AUTOPILOT_REPLY_QUEUE_NAME]
