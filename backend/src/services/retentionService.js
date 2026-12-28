import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { NotFoundError } from '../shared/errors.js'
import { insertDataRequestAudit } from '../repositories/dataRequestsRepository.js'
import {
  countConversationsPastRetention,
  deleteConversationsById,
  deleteCustomersWithoutConversations,
  findConversationRetentionMonths,
  lockConversationsPastRetention,
  updateConversationRetentionMonths,
} from '../repositories/retentionRepository.js'
import { BUSINESS_NOT_FOUND_MESSAGE } from '../shared/messages.js'

// How long data is kept (#210). docs/data-requests.md lists the same times for people.
const SECONDS_PER_DAY = 24 * 60 * 60
export const AI_PAYLOAD_RETENTION_SECONDS = 30 * SECONDS_PER_DAY
export const WEBHOOK_DELIVERY_RETENTION_SECONDS = 30 * SECONDS_PER_DAY
export const FINISHED_JOB_RETENTION_SECONDS = 14 * SECONDS_PER_DAY
// Expired invitations stay on the Team page for a while, so they can be sent again (#207).
export const EXPIRED_INVITATION_RETENTION_SECONDS = 30 * SECONDS_PER_DAY
// Match the CHECK on businesses.conversation_retention_months.
export const MINIMUM_RETENTION_MONTHS = 1
export const MAXIMUM_RETENTION_MONTHS = 120

// Deletes one batch of old resolved conversations, and the customers who have no other conversation.
export async function deleteConversationBatchPastRetention({ batchSize, realtimePublisher }) {
  const { conversationRows, customerCount } = await runInTransaction(async (client) => {
    const lockedRows = await lockConversationsPastRetention(client, { batchSize })
    if (lockedRows.length === 0) {
      return { conversationRows: [], customerCount: 0 }
    }
    await deleteConversationsById(client, { conversationIds: lockedRows.map((row) => row.id) })
    const deletedCustomerCount = await deleteCustomersWithoutConversations(client, {
      customerIds: [...new Set(lockedRows.map((row) => row.customer_id))],
    })
    return { conversationRows: lockedRows, customerCount: deletedCustomerCount }
  })
  realtimePublisher.publish(
    conversationRows.map((row) => ({ type: 'conversation.deleted', businessId: row.business_id, conversationId: row.id })),
  )
  return { conversationCount: conversationRows.length, customerCount }
}

export async function getConversationRetention({ businessId }) {
  const months = await findConversationRetentionMonths(pool, { businessId })
  if (months === null) {
    throw new NotFoundError(BUSINESS_NOT_FOUND_MESSAGE)
  }
  return { conversationRetentionMonths: months }
}

export async function previewConversationRetention({ businessId, months }) {
  return { conversationCount: await countConversationsPastRetention(pool, { businessId, months }) }
}

export async function setConversationRetention({ businessId, actorUserId, months }) {
  return runInTransaction(async (client) => {
    const previousMonths = await findConversationRetentionMonths(client, { businessId, isLocked: true })
    if (previousMonths === null) {
      throw new NotFoundError(BUSINESS_NOT_FOUND_MESSAGE)
    }
    if (previousMonths !== months) {
      await updateConversationRetentionMonths(client, { businessId, months })
      await insertDataRequestAudit(client, {
        businessId,
        action: 'conversation_retention_changed',
        actorUserId,
        details: { fromMonths: previousMonths, toMonths: months },
      })
    }
    return { conversationRetentionMonths: months }
  })
}
