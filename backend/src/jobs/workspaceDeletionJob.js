import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { enqueueJob } from './jobQueue.js'
import { PermanentJobError } from '../shared/errors.js'
import { isValidUuid } from '../utils/inputValidation.js'
import { logger as applicationLogger } from '../observability/logger.js'
import { DATA_REQUEST_AUDIT_RETENTION_SECONDS } from '../services/dataRequestsService.js'
import { deleteAuditEventsOlderThan } from '../repositories/auditLogRepository.js'
import { UNVERIFIED_SIGN_UP_LIFETIME_SECONDS } from '../services/emailVerificationService.js'
import { findBusinessIdsWithStaleUnverifiedOwner } from '../repositories/usersRepository.js'
import {
  countBusinessData,
  deleteBusiness,
  deleteDataRequestAuditOlderThan,
  findBusinessIdsDueForDeletion,
  insertDataRequestAudit,
  lockBusinessDueForDeletion,
  scheduleBusinessDeletion,
} from '../repositories/dataRequestsRepository.js'

// The workspace_deletion queue (#203). Its sweep runs every few minutes and:
//   1. schedules the deletion, due at once, of every workspace whose owner signed up more than 7 days ago and
//      never confirmed their email (#205), which frees the email,
//   2. enqueues one job per workspace whose waiting period is over, and
//   3. deletes audit log rows older than 2 years, and
//   4. deletes expired widget sessions of visitors who never wrote (#167), with the name and email they gave.
// The job deletes the workspace in one transaction, after checking it is still due (the owner may have cancelled),
// and writes a 'workspace_deleted' audit row that outlives it.
//
// The jobs are platform jobs (business_id NULL, the workspace id in the payload): a job of the business itself
// would be deleted by the cascade while it runs.

export const WORKSPACE_DELETION_QUEUE_NAME = 'workspace_deletion'
const SWEEP_BATCH_SIZE = 20
export const WORKSPACE_DELETION_QUEUE_DEFINITION = Object.freeze({
  concurrency: 1,
  perBusinessConcurrency: 1,
  timeoutMilliseconds: 5 * 60_000,
  retryBaseDelayMilliseconds: 60_000,
  retryMaximumDelayMilliseconds: 30 * 60_000,
  sweepIntervalMilliseconds: 5 * 60_000,
})

export function createWorkspaceDeletionQueue({ databaseExecutor = pool, logger = applicationLogger } = {}) {
  async function handle(job) {
    const businessId = job.payload?.businessId
    if (!isValidUuid(businessId ?? '')) {
      throw new PermanentJobError('workspace_deletion job needs a businessId.')
    }
    const deletedCounts = await runInTransaction(async (client) => {
      if (!(await lockBusinessDueForDeletion(client, { businessId }))) {
        return null
      }
      const counts = await countBusinessData(client, { businessId })
      await deleteBusiness(client, { businessId })
      await insertDataRequestAudit(client, {
        businessId,
        action: 'workspace_deleted',
        details: {
          staffCount: counts.staff_count,
          customerCount: counts.customer_count,
          conversationCount: counts.conversation_count,
          messageCount: counts.message_count,
        },
      })
      return counts
    })
    if (deletedCounts) {
      logger.info('Workspace deleted', { businessId })
    }
  }

  async function scheduleUnverifiedSignUps() {
    const staleBusinessIds = await findBusinessIdsWithStaleUnverifiedOwner(databaseExecutor, {
      olderThanSeconds: UNVERIFIED_SIGN_UP_LIFETIME_SECONDS,
      maximumCount: SWEEP_BATCH_SIZE,
    })
    for (const businessId of staleBusinessIds) {
      await runInTransaction(async (client) => {
        const scheduledRow = await scheduleBusinessDeletion(client, { businessId, waitSeconds: 0 })
        if (scheduledRow) {
          await insertDataRequestAudit(client, {
            businessId,
            action: 'workspace_deletion_scheduled',
            details: { reason: 'email_not_verified', deletionDueAt: scheduledRow.deletion_due_at },
          })
        }
      })
      logger.info('Unverified sign-up scheduled for deletion', { businessId })
    }
  }

  async function sweep() {
    await scheduleUnverifiedSignUps()
    const dueBusinessIds = await findBusinessIdsDueForDeletion(databaseExecutor, { maximumCount: SWEEP_BATCH_SIZE })
    for (const businessId of dueBusinessIds) {
      await enqueueJob(databaseExecutor, {
        queueName: WORKSPACE_DELETION_QUEUE_NAME,
        payload: { businessId },
        dedupeKey: `workspace-deletion:${businessId}`,
      })
    }
    const purgedCount = await deleteDataRequestAuditOlderThan(databaseExecutor, {
      retentionSeconds: DATA_REQUEST_AUDIT_RETENTION_SECONDS,
    })
    const purgedAuditCount = await deleteAuditEventsOlderThan(databaseExecutor, {
      retentionSeconds: DATA_REQUEST_AUDIT_RETENTION_SECONDS,
    })
    if (purgedAuditCount > 0) {
      logger.info('Old audit log rows deleted', { purgedCount: purgedAuditCount })
    }
    if (purgedCount > 0) {
      logger.info('Old data request audit rows deleted', { purgedCount })
    }
  }

  return { ...WORKSPACE_DELETION_QUEUE_DEFINITION, handle, sweep }
}
