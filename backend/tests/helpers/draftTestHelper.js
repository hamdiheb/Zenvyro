import request from 'supertest'
import { pool } from '../../src/db/databasePool.js'
import { toJob } from '../../src/jobs/jobQueue.js'
import { createDraftReviewQueue } from '../../src/jobs/draftReviewJob.js'
import { DRAFT_REVIEW_QUEUE_NAME } from '../../src/services/messageDraftsService.js'
import { noopRealtimePublisher } from '../../src/realtime/realtimePublisher.js'

// A review that finds the text compliant: the suggestion is the text itself, as the enforcement module returns.
export function buildCompliantVerdict(text) {
  return {
    grammar_status: 'passed',
    policy_status: 'passed',
    tone_status: 'passed',
    issues: [],
    suggestion: text,
    changes: [],
    is_meaning_preserved: true,
    is_blocking: false,
    review_coverage: 'full',
    config_version_id: null,
    prompt_version: 'test',
    ai_run_id: null,
  }
}

// Runs the queued review job of one revision with a scripted verdict, as the worker would.
export async function runDraftReviewJob(revisionId, verdict) {
  const jobResult = await pool.query(
    `SELECT * FROM jobs WHERE queue_name = $1 AND dedupe_key = $2 ORDER BY id DESC LIMIT 1`,
    [DRAFT_REVIEW_QUEUE_NAME, revisionId],
  )
  const queue = createDraftReviewQueue({ reviewText: async () => verdict, realtimePublisher: noopRealtimePublisher })
  await queue.handle(toJob(jobResult.rows[0]), { signal: new AbortController().signal })
}

// Sends a staff reply the only way Human Mode allows (#42): draft, review (scripted as compliant), approve.
// Returns the approve response.
export async function sendApprovedStaffReply(app, { cookieHeader, conversationId, body }) {
  const createResponse = await request(app)
    .post(`/api/conversations/${conversationId}/drafts`)
    .set('Cookie', cookieHeader)
    .send({ body })
  if (createResponse.status !== 202) {
    throw new Error(`Creating the draft failed with ${createResponse.status}: ${JSON.stringify(createResponse.body)}`)
  }
  const { id: draftId, currentRevisionId: revisionId } = createResponse.body.draft
  await runDraftReviewJob(revisionId, buildCompliantVerdict(body))
  return request(app).post(`/api/drafts/${draftId}/approve`).set('Cookie', cookieHeader).send({ revisionId })
}
