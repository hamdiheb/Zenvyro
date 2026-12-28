import { ConflictError, NotFoundError } from '../shared/errors.js'
import { insertConversationEvent } from '../repositories/conversationEventsRepository.js'
import {
  findConversationForBusiness,
  lockConversationForBusiness,
  updateConversationRating,
} from '../repositories/conversationsRepository.js'
import { runConversationCommand } from './conversationMessagesService.js'
import { RESOLVED_STATUS } from '../utils/conversationValues.js'
import { toPublicConversation, toVisitorConversationState } from './conversationViews.js'
import { CONVERSATION_NOT_FOUND_MESSAGE } from '../shared/messages.js'

const NOT_RESOLVED_MESSAGE = 'You can rate this chat when it is finished.'
const ALREADY_RATED_MESSAGE = 'You have already rated this chat.'
const RATING_NOT_SAVED_MESSAGE = 'Your rating could not be saved. Please try again.'

// The visitor rates a resolved conversation, once each time it is resolved (#216). Returns what the visitor may see.
export async function rateWidgetConversation({ widgetSession, score, comment, realtimePublisher }) {
  const { business_id: businessId, conversation_id: conversationId } = widgetSession
  if (!conversationId) {
    throw new NotFoundError(CONVERSATION_NOT_FOUND_MESSAGE)
  }
  const { conversation } = await runConversationCommand(
    { realtimePublisher, failureMessage: RATING_NOT_SAVED_MESSAGE },
    async (client) => {
      const lockedConversationRow = await lockConversationForBusiness(client, { businessId, conversationId })
      if (!lockedConversationRow) {
        throw new NotFoundError(CONVERSATION_NOT_FOUND_MESSAGE)
      }
      if (lockedConversationRow.status !== RESOLVED_STATUS) {
        throw new ConflictError(NOT_RESOLVED_MESSAGE)
      }
      const isSaved = await updateConversationRating(client, { businessId, conversationId, score, comment })
      if (!isSaved) {
        throw new ConflictError(ALREADY_RATED_MESSAGE)
      }
      await insertConversationEvent(client, {
        businessId,
        conversationId,
        eventType: 'csat_rated',
        actorType: 'customer',
        details: { score },
      })
      const ratedConversation = toPublicConversation(await findConversationForBusiness(client, { businessId, conversationId }))
      return {
        conversation: ratedConversation,
        events: [{ type: 'conversation.updated', businessId, conversation: ratedConversation }],
      }
    },
  )
  return toVisitorConversationState(conversation)
}
