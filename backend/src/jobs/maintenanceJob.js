import { pool } from '../db/databasePool.js'
import { enqueueJob } from './jobQueue.js'
import { logger as applicationLogger } from '../observability/logger.js'
import { deleteExpiredRows, deleteFinishedJobs, deleteOldWebhookDeliveries, purgeAiRunPayloads } from '../repositories/retentionRepository.js'
import {
  AI_PAYLOAD_RETENTION_SECONDS,
  EXPIRED_INVITATION_RETENTION_SECONDS,
  FINISHED_JOB_RETENTION_SECONDS,
  WEBHOOK_DELIVERY_RETENTION_SECONDS,
  deleteConversationBatchPastRetention,
} from '../services/retentionService.js'
import { MAINTENANCE_QUEUE_NAME } from './queueNames.js'

// The maintenance queue (#210): deletes data that has passed its keeping time. Its sweep adds one job every 30
// minutes; the dedupe key keeps it to one at a time, also with several workers. Every step can run again safely.

export const MAINTENANCE_QUEUE_DEFINITION = Object.freeze({
  concurrency: 1,
  perBusinessConcurrency: 1,
  timeoutMilliseconds: 5 * 60_000,
  retryBaseDelayMilliseconds: 60_000,
  retryMaximumDelayMilliseconds: 30 * 60_000,
  sweepIntervalMilliseconds: 30 * 60_000,
})
const BATCH_SIZE = 500
// Deleting a conversation cascades to everything in it, so these batches are smaller.
const CONVERSATION_BATCH_SIZE = 50
// A large backlog is spread over several runs, so one run never keeps the database busy for long.
const MAXIMUM_BATCHES_PER_STEP = 20

export function createMaintenanceQueue({
  realtimePublisher,
  databaseExecutor = pool,
  logger = applicationLogger,
  batchSize = BATCH_SIZE,
  conversationBatchSize = CONVERSATION_BATCH_SIZE,
}) {
  const expiredRowsStep = (tableName, expiredForSeconds = 0) => ({
    name: `expired ${tableName}`,
    batchSize,
    runBatch: () => deleteExpiredRows(databaseExecutor, { tableName, expiredForSeconds, batchSize }),
  })

  // runBatch returns how many rows it changed. A full batch means there may be more.
  const steps = [
    {
      name: 'ai_runs payloads',
      batchSize,
      runBatch: () => purgeAiRunPayloads(databaseExecutor, { olderThanSeconds: AI_PAYLOAD_RETENTION_SECONDS, batchSize }),
    },
    {
      name: 'finished jobs',
      batchSize,
      runBatch: () => deleteFinishedJobs(databaseExecutor, { olderThanSeconds: FINISHED_JOB_RETENTION_SECONDS, batchSize }),
    },
    {
      name: 'webhook deliveries',
      batchSize,
      runBatch: () => deleteOldWebhookDeliveries(databaseExecutor, { olderThanSeconds: WEBHOOK_DELIVERY_RETENTION_SECONDS, batchSize }),
    },
    expiredRowsStep('sessions'),
    // Also visitors who opened the chat and never wrote: their name and email go with the session (#167).
    expiredRowsStep('widget_sessions'),
    expiredRowsStep('user_invitations', EXPIRED_INVITATION_RETENTION_SECONDS),
    expiredRowsStep('password_reset_tokens'),
    expiredRowsStep('email_verification_tokens'),
    expiredRowsStep('email_change_tokens'),
    expiredRowsStep('sign_in_challenges'),
    {
      name: 'resolved conversations',
      batchSize: conversationBatchSize,
      runBatch: async () => {
        const deleted = await deleteConversationBatchPastRetention({ batchSize: conversationBatchSize, realtimePublisher })
        return deleted.conversationCount
      },
    },
  ]

  async function runStep(step, signal) {
    let changedCount = 0
    for (let batchNumber = 1; batchNumber <= MAXIMUM_BATCHES_PER_STEP; batchNumber += 1) {
      signal?.throwIfAborted()
      const batchCount = await step.runBatch()
      changedCount += batchCount
      if (batchCount < step.batchSize) {
        break
      }
    }
    if (changedCount > 0) {
      logger.info('Maintenance cleaned up', { step: step.name, changedCount })
    }
  }

  // A step that fails does not hold up the others; the job then fails, so it is tried again and counted.
  async function handle(_job, { signal } = {}) {
    const failedStepNames = []
    for (const step of steps) {
      signal?.throwIfAborted()
      try {
        await runStep(step, signal)
      } catch (error) {
        signal?.throwIfAborted()
        logger.error(`Maintenance step "${step.name}" failed:`, error)
        failedStepNames.push(step.name)
      }
    }
    if (failedStepNames.length > 0) {
      throw new Error(`Maintenance steps failed: ${failedStepNames.join(', ')}.`)
    }
  }

  async function sweep() {
    await enqueueJob(databaseExecutor, { queueName: MAINTENANCE_QUEUE_NAME, dedupeKey: 'maintenance' })
  }

  return { ...MAINTENANCE_QUEUE_DEFINITION, handle, sweep }
}
