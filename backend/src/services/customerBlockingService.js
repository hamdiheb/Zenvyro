import { runInTransaction } from '../db/runInTransaction.js'
import { NotFoundError } from '../shared/errors.js'
import { cancelQueuedJobs } from '../jobs/jobQueue.js'
import { AUTOPILOT_REPLY_QUEUE_NAME } from './conversationStateMachine.js'
import { setCustomerBlocked } from '../repositories/customersRepository.js'
import { findConversationForBusiness } from '../repositories/conversationsRepository.js'
import { findConversationIdsForCustomer } from '../repositories/dataRequestsRepository.js'
import { recordAuditEvent } from './auditLogService.js'
import { toPublicConversation } from './conversationViews.js'

// Blocking a customer (#166), for owners and admins. A blocked customer's chat sessions answer 403 and their open
// chats are disconnected. Nothing is deleted: staff still read the conversations, and unblocking gives the chat back.
// Setting the state it already has changes nothing and is not an error.
export async function changeCustomerBlocked({ businessId, actorUserId, customerId, isBlocked, realtimePublisher }) {
  const { conversations, hasChanged } = await runInTransaction(async (client) => {
    const change = await setCustomerBlocked(client, { businessId, customerId, isBlocked })
    if (!change) {
      throw new NotFoundError('Customer not found.')
    }
    if (!change.hasChanged) {
      return { conversations: [], hasChanged: false }
    }
    const conversationIds = await findConversationIdsForCustomer(client, { businessId, customerId })
    const changedConversations = []
    for (const conversationId of conversationIds) {
      if (isBlocked) {
        // The AI does not answer someone who was just blocked.
        await cancelQueuedJobs(client, { businessId, queueNames: [AUTOPILOT_REPLY_QUEUE_NAME], payloadContains: { conversationId } })
      }
      const conversationRow = await findConversationForBusiness(client, { businessId, conversationId })
      if (conversationRow) {
        changedConversations.push(toPublicConversation(conversationRow))
      }
    }
    await recordAuditEvent(client, {
      businessId,
      actorUserId,
      action: isBlocked ? 'customer.blocked' : 'customer.unblocked',
      targetType: 'customer',
      targetId: customerId,
    })
    return { conversations: changedConversations, hasChanged: true }
  })

  if (hasChanged) {
    realtimePublisher.publish([
      ...conversations.map((conversation) => ({ type: 'conversation.updated', businessId, conversation })),
      // Last: the sockets are gone afterwards, and their next handshake is refused.
      ...(isBlocked ? conversations.map(({ id }) => ({ type: 'visitor.blocked', businessId, conversationId: id })) : []),
    ])
  }
  return { customerId, isBlocked }
}
