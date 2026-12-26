import bcrypt from 'bcrypt'
import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { environmentConfig } from '../config/environmentConfig.js'
import { ApplicationError } from '../utils/applicationError.js'
import { logger } from '../observability/logger.js'
import { cancelQueuedJobs } from '../jobs/jobQueue.js'
import { AUTOPILOT_REPLY_QUEUE_NAME } from './conversationStateMachine.js'
import { enqueueEmail } from '../email/emailDeliveryJob.js'
import { isEmailDeliveryEnabled } from '../email/emailTransport.js'
import { findUserPasswordHashInBusiness } from '../repositories/usersRepository.js'
import {
  cancelBusinessDeletion,
  countCustomerData,
  deleteCustomer,
  findBusinessDeletionStatus,
  findConversationIdsForCustomer,
  findDataRequestAuditForBusiness,
  insertDataRequestAudit,
  lockCustomerForDataRequest,
  readCustomerDataForExport,
  scheduleBusinessDeletion,
} from '../repositories/dataRequestsRepository.js'

// Data subject requests (#203, GDPR Articles 15 and 17).
//   Customer export and deletion: owners and admins. Deletion is immediate and permanent.
//   Workspace deletion: the owner only. It waits WORKSPACE_DELETION_WAIT_SECONDS, during which the widget is off
//   and the owner can cancel; the workspace_deletion queue then deletes it.
// Each of these writes a data_request_audit_log row in the same transaction as the work, so there is never an
// export or a deletion without its record.

const SECONDS_PER_DAY = 24 * 60 * 60
export const WORKSPACE_DELETION_WAIT_SECONDS = 14 * SECONDS_PER_DAY
export const DATA_REQUEST_AUDIT_RETENTION_SECONDS = 2 * 365 * SECONDS_PER_DAY
export const EXPORT_FORMAT_VERSION = 1
const AUDIT_LIST_LIMIT = 100

const CUSTOMER_NOT_FOUND_MESSAGE = 'Customer not found.'
const CUSTOMER_NAME_MISMATCH_MESSAGE = 'The name you typed does not match this customer. Nothing was deleted.'
const WORKSPACE_CONFIRMATION_MESSAGE = 'The workspace name or your password is not correct. Nothing was changed.'
const ALREADY_SCHEDULED_MESSAGE = 'This workspace is already scheduled for deletion.'
const NOT_SCHEDULED_MESSAGE = 'This workspace is not scheduled for deletion.'
const BUSINESS_NOT_FOUND_MESSAGE = 'Business not found.'

// 15/03/2027, in UTC: the date a workspace deletion is due, for emails.
export function formatEuropeanDate(date) {
  const day = String(date.getUTCDate()).padStart(2, '0')
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  return `${day}/${month}/${date.getUTCFullYear()}`
}

function toPublicCustomer(customerRow) {
  return {
    id: customerRow.id,
    name: customerRow.name,
    email: customerRow.email,
    externalId: customerRow.external_id,
    createdAt: customerRow.created_at,
    updatedAt: customerRow.updated_at,
  }
}

async function requireLockedCustomer(client, { businessId, customerId }) {
  const customerRow = await lockCustomerForDataRequest(client, { businessId, customerId })
  if (!customerRow) {
    throw new ApplicationError(404, CUSTOMER_NOT_FOUND_MESSAGE)
  }
  return customerRow
}

// Everything stored about one customer, as one JSON document. Rows keep their database column names.
export async function exportCustomerData({ businessId, actorUserId, customerId }) {
  return runInTransaction(async (client) => {
    const customerRow = await requireLockedCustomer(client, { businessId, customerId })
    const customerData = await readCustomerDataForExport(client, { businessId, customerId })
    await insertDataRequestAudit(client, {
      businessId,
      action: 'customer_exported',
      actorUserId,
      customerId,
      details: {
        conversationCount: customerData.conversations.length,
        messageCount: customerData.messages.length,
      },
    })
    return {
      exportFormatVersion: EXPORT_FORMAT_VERSION,
      exportedAt: new Date().toISOString(),
      customer: toPublicCustomer(customerRow),
      ...customerData,
    }
  })
}

// Deletes the customer and everything about them, at once. customerName must match the customer's name, so a
// mistyped id or a slip of the mouse cannot delete the wrong person.
export async function deleteCustomerData({ businessId, actorUserId, customerId, customerName, realtimePublisher }) {
  const result = await runInTransaction(async (client) => {
    const customerRow = await requireLockedCustomer(client, { businessId, customerId })
    if (customerRow.name.trim() !== customerName.trim()) {
      throw new ApplicationError(400, CUSTOMER_NAME_MISMATCH_MESSAGE)
    }
    const counts = await countCustomerData(client, { businessId, customerId })
    const conversationIds = await findConversationIdsForCustomer(client, { businessId, customerId })

    // Queued AI replies for these conversations have nothing left to answer.
    for (const conversationId of conversationIds) {
      await cancelQueuedJobs(client, {
        businessId,
        queueNames: [AUTOPILOT_REPLY_QUEUE_NAME],
        payloadContains: { conversationId },
      })
    }
    await deleteCustomer(client, { businessId, customerId })
    await insertDataRequestAudit(client, {
      businessId,
      action: 'customer_deleted',
      actorUserId,
      customerId,
      details: { conversationCount: counts.conversation_count, messageCount: counts.message_count },
    })
    return { conversationIds, conversationCount: counts.conversation_count, messageCount: counts.message_count }
  })
  // Takes the customer off every open inbox (#193).
  realtimePublisher.publish(
    result.conversationIds.map((conversationId) => ({ type: 'conversation.deleted', businessId, conversationId })),
  )
  return result
}

function toDeletionStatus(businessRow) {
  return {
    deletionRequestedAt: businessRow.deletion_requested_at,
    deletionDueAt: businessRow.deletion_due_at,
  }
}

export async function getWorkspaceDeletionStatus({ businessId }) {
  const businessRow = await findBusinessDeletionStatus(pool, { businessId })
  if (!businessRow) {
    throw new ApplicationError(404, BUSINESS_NOT_FOUND_MESSAGE)
  }
  return toDeletionStatus(businessRow)
}

// The owner confirms with the workspace name and their password. A wrong value answers 403 (not 401, which
// the app reads as "signed out").
export async function scheduleWorkspaceDeletion({ businessId, actorUserId, actorEmail, businessName, password }) {
  const businessRow = await findBusinessDeletionStatus(pool, { businessId })
  if (!businessRow) {
    throw new ApplicationError(404, BUSINESS_NOT_FOUND_MESSAGE)
  }
  const passwordHash = await findUserPasswordHashInBusiness(pool, { businessId, userId: actorUserId })
  const isPasswordValid = passwordHash ? await bcrypt.compare(password, passwordHash) : false
  if (!isPasswordValid || businessRow.name.trim() !== businessName.trim()) {
    throw new ApplicationError(403, WORKSPACE_CONFIRMATION_MESSAGE)
  }

  return runInTransaction(async (client) => {
    const scheduledRow = await scheduleBusinessDeletion(client, {
      businessId,
      waitSeconds: WORKSPACE_DELETION_WAIT_SECONDS,
    })
    if (!scheduledRow) {
      throw new ApplicationError(409, ALREADY_SCHEDULED_MESSAGE)
    }
    await insertDataRequestAudit(client, {
      businessId,
      action: 'workspace_deletion_scheduled',
      actorUserId,
      details: { deletionDueAt: scheduledRow.deletion_due_at },
    })
    if (isEmailDeliveryEnabled()) {
      await enqueueEmail(client, {
        businessId,
        template: 'workspaceDeletionScheduled',
        recipient: actorEmail,
        data: {
          businessName: businessRow.name,
          deletionDate: formatEuropeanDate(new Date(scheduledRow.deletion_due_at)),
          settingsLink: `${environmentConfig.staffAppBaseUrl}/dashboard/data-privacy`,
        },
      })
    } else {
      logger.warn('Workspace deletion scheduled while email is off; the owner gets no confirmation email.')
    }
    return toDeletionStatus(scheduledRow)
  })
}

export async function cancelWorkspaceDeletion({ businessId, actorUserId }) {
  return runInTransaction(async (client) => {
    const cancelledCount = await cancelBusinessDeletion(client, { businessId })
    if (cancelledCount === 0) {
      throw new ApplicationError(409, NOT_SCHEDULED_MESSAGE)
    }
    await insertDataRequestAudit(client, { businessId, action: 'workspace_deletion_cancelled', actorUserId })
    return { deletionRequestedAt: null, deletionDueAt: null }
  })
}

function toPublicAuditEntry(auditRow) {
  return {
    id: String(auditRow.id),
    action: auditRow.action,
    actorUserId: auditRow.actor_user_id,
    actorName: auditRow.actor_name,
    customerId: auditRow.customer_id,
    details: auditRow.details,
    createdAt: auditRow.created_at,
  }
}

export async function listDataRequestAudit({ businessId }) {
  const auditRows = await findDataRequestAuditForBusiness(pool, { businessId, limit: AUDIT_LIST_LIMIT })
  return auditRows.map(toPublicAuditEntry)
}
