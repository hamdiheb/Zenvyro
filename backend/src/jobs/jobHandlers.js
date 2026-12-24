import { reviewText } from '../enforcement/index.js'
import { completeJson } from '../ai/aiClient.js'
import { getActiveConfigForBusiness } from '../services/businessConfigService.js'
import { retrieveKnowledgeArticles } from '../autopilot/knowledgeRetrieval.js'
import { DRAFT_REVIEW_QUEUE_NAME } from '../services/messageDraftsService.js'
import { AUTOPILOT_REPLY_QUEUE_NAME } from '../services/conversationStateMachine.js'
import { createDraftReviewQueue } from './draftReviewJob.js'
import { createAutopilotReplyQueue } from './autopilotReplyJob.js'
import { EMAIL_DELIVERY_QUEUE_NAME, createEmailDeliveryQueue } from '../email/emailDeliveryJob.js'
import { WORKSPACE_DELETION_QUEUE_NAME, createWorkspaceDeletionQueue } from './workspaceDeletionJob.js'

// The queues this application runs, by queue name. Each entry is a queue definition (see jobWorker.js):
// { handle, concurrency, perBusinessConcurrency, timeoutMilliseconds, retryBaseDelayMilliseconds,
//   retryMaximumDelayMilliseconds }.
//
// A worker only claims jobs of the queues listed here; jobs of other queues wait for a worker that has them.
// Planned queues (review §18.3): handoff_summary, geo_enrichment (#55), cleanup jobs (#56).
//
// realtimePublisher: how jobs tell clients about their results. The API process passes its Socket.IO publisher
// when it runs the worker in-process. A separate worker process has no sockets yet (R24), so it passes the
// no-op publisher: draft reviews fall back to polling (GET /api/drafts/:id), and AI replies reach an open
// widget only when it reloads. Run the worker in-process (the development default) until #58.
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
    [EMAIL_DELIVERY_QUEUE_NAME]: createEmailDeliveryQueue(),
    [WORKSPACE_DELETION_QUEUE_NAME]: createWorkspaceDeletionQueue(),
  }
}
