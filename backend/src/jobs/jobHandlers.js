import { reviewText } from '../enforcement/index.js'
import { completeJson } from '../ai/aiClient.js'
import { getActiveConfigForBusiness } from '../services/businessConfigService.js'
import { retrieveKnowledgeArticles } from '../autopilot/knowledgeRetrieval.js'
import { DRAFT_REVIEW_QUEUE_NAME } from '../services/messageDraftsService.js'
import { AUTOPILOT_REPLY_QUEUE_NAME } from '../services/conversationStateMachine.js'
import { createDraftReviewQueue } from './draftReviewJob.js'
import { createAutopilotReplyQueue } from './autopilotReplyJob.js'
import { EMAIL_DELIVERY_QUEUE_NAME, createEmailDeliveryQueue } from '../email/emailDeliveryJob.js'
import { ESCALATION_EMAIL_QUEUE_NAME, createEscalationEmailQueue } from './escalationEmailJob.js'
import { HANDOFF_SUMMARY_QUEUE_NAME, createHandoffSummaryQueue } from './handoffSummaryJob.js'
import { MAINTENANCE_QUEUE_NAME, createMaintenanceQueue } from './maintenanceJob.js'
import { REPLY_EMAIL_QUEUE_NAME, createReplyEmailQueue } from './replyEmailJob.js'
import { WEBHOOK_DELIVERY_QUEUE_NAME, createWebhookDeliveryQueue } from './webhookDeliveryJob.js'
import { WORKSPACE_DELETION_QUEUE_NAME, createWorkspaceDeletionQueue } from './workspaceDeletionJob.js'

// The queues this application runs, by queue name. Each entry is a queue definition (see jobWorker.js):
// { handle, concurrency, perBusinessConcurrency, timeoutMilliseconds, retryBaseDelayMilliseconds,
//   retryMaximumDelayMilliseconds }.
//
// A worker only claims jobs of the queues listed here; jobs of other queues wait for a worker that has them.
// Planned queue (review §18.3): geo_enrichment (#55).
//
// realtimePublisher: how jobs tell clients about their results. The API process passes its Socket.IO publisher
// when it runs the worker in-process. A separate worker passes one that reaches the API's sockets through
// Postgres (realtime/realtimeCluster.js, #179).
export function createJobHandlers({ realtimePublisher }) {
  return {
    [DRAFT_REVIEW_QUEUE_NAME]: createDraftReviewQueue({ reviewText, realtimePublisher }),
    [AUTOPILOT_REPLY_QUEUE_NAME]: createAutopilotReplyQueue({
      completeJson,
      reviewText,
      getActiveConfig: getActiveConfigForBusiness,
      retrieveKnowledge: retrieveKnowledgeArticles,
      realtimePublisher,
    }),
    [HANDOFF_SUMMARY_QUEUE_NAME]: createHandoffSummaryQueue({
      completeJson,
      getActiveConfig: getActiveConfigForBusiness,
      realtimePublisher,
    }),
    [ESCALATION_EMAIL_QUEUE_NAME]: createEscalationEmailQueue(),
    [REPLY_EMAIL_QUEUE_NAME]: createReplyEmailQueue(),
    [EMAIL_DELIVERY_QUEUE_NAME]: createEmailDeliveryQueue(),
    [WEBHOOK_DELIVERY_QUEUE_NAME]: createWebhookDeliveryQueue(),
    [WORKSPACE_DELETION_QUEUE_NAME]: createWorkspaceDeletionQueue(),
    [MAINTENANCE_QUEUE_NAME]: createMaintenanceQueue({ realtimePublisher }),
  }
}
