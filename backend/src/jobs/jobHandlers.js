import {
  DRAFT_REVIEW_QUEUE_NAME,
  AUTOPILOT_REPLY_QUEUE_NAME,
  EMAIL_DELIVERY_QUEUE_NAME,
  ESCALATION_EMAIL_QUEUE_NAME,
  HANDOFF_SUMMARY_QUEUE_NAME,
  MAINTENANCE_QUEUE_NAME,
  REPLY_EMAIL_QUEUE_NAME,
  WEBHOOK_DELIVERY_QUEUE_NAME,
  WORKSPACE_DELETION_QUEUE_NAME,
} from './queueNames.js'
import { createDraftReviewQueue } from './draftReviewJob.js'
import { createAutopilotReplyQueue } from './autopilotReplyJob.js'
import { createEmailDeliveryQueue } from '../email/emailDeliveryJob.js'
import { createEscalationEmailQueue } from './escalationEmailJob.js'
import { createHandoffSummaryQueue } from './handoffSummaryJob.js'
import { createMaintenanceQueue } from './maintenanceJob.js'
import { createReplyEmailQueue } from './replyEmailJob.js'
import { createWebhookDeliveryQueue } from './webhookDeliveryJob.js'
import { createWorkspaceDeletionQueue } from './workspaceDeletionJob.js'

// The queues this application runs, by queue name. Each entry is a queue definition (see jobWorker.js):
// { handle, concurrency, perBusinessConcurrency, timeoutMilliseconds, retryBaseDelayMilliseconds,
//   retryMaximumDelayMilliseconds }.
//
// A worker only claims jobs of the queues listed here; jobs of other queues wait for a worker that has them.
// Planned queue (review §18.3): geo_enrichment (#55).
//
// Everything the jobs need is passed in by the container (src/bootstrap/createContainer.js).
// realtimePublisher: how jobs tell clients about their results. The API process passes its Socket.IO publisher
// when it runs the worker in-process. A separate worker passes one that reaches the API's sockets through
// Postgres (realtime/realtimeCluster.js, #179).
export function createJobHandlers({ completeJson, reviewText, getActiveConfig, retrieveKnowledge, realtimePublisher, now }) {
  return {
    [DRAFT_REVIEW_QUEUE_NAME]: createDraftReviewQueue({ reviewText, realtimePublisher }),
    [AUTOPILOT_REPLY_QUEUE_NAME]: createAutopilotReplyQueue({
      completeJson,
      reviewText,
      getActiveConfig,
      retrieveKnowledge,
      realtimePublisher,
      now,
    }),
    [HANDOFF_SUMMARY_QUEUE_NAME]: createHandoffSummaryQueue({
      completeJson,
      getActiveConfig,
      realtimePublisher,
    }),
    [ESCALATION_EMAIL_QUEUE_NAME]: createEscalationEmailQueue(),
    [REPLY_EMAIL_QUEUE_NAME]: createReplyEmailQueue(),
    [EMAIL_DELIVERY_QUEUE_NAME]: createEmailDeliveryQueue(),
    [WEBHOOK_DELIVERY_QUEUE_NAME]: createWebhookDeliveryQueue({ now }),
    [WORKSPACE_DELETION_QUEUE_NAME]: createWorkspaceDeletionQueue(),
    [MAINTENANCE_QUEUE_NAME]: createMaintenanceQueue({ realtimePublisher }),
  }
}
