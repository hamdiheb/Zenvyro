import { reviewText } from '../enforcement/index.js'
import { DRAFT_REVIEW_QUEUE_NAME } from '../services/messageDraftsService.js'
import { createDraftReviewQueue } from './draftReviewJob.js'

// The queues this application runs, by queue name. Each entry is a queue definition (see jobWorker.js):
// { handle, concurrency, perBusinessConcurrency, timeoutMilliseconds, retryBaseDelayMilliseconds,
//   retryMaximumDelayMilliseconds }.
//
// A worker only claims jobs of the queues listed here; jobs of other queues wait for a worker that has them.
// Planned queues (review §18.3): autopilot_reply (#44), handoff_summary, geo_enrichment (#55), cleanup jobs (#56).
//
// realtimePublisher: how jobs tell clients about their results. The API process passes its Socket.IO publisher
// when it runs the worker in-process. A separate worker process has no sockets yet (R24), so it passes the
// no-op publisher and clients fall back to reading the draft (GET /api/drafts/:id).
export function createJobHandlers({ realtimePublisher }) {
  return {
    [DRAFT_REVIEW_QUEUE_NAME]: createDraftReviewQueue({ reviewText, realtimePublisher }),
  }
}
