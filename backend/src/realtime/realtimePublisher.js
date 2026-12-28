import {
  buildConversationRoomName,
  buildConversationVisitorRoomName,
  buildBusinessRoomName,
  buildUserRoomName,
  buildSessionRoomName,
  buildWidgetSessionRoomName,
} from './conversationRoomNames.js'
import {
  ACTION_REQUEST_CHANGED_EVENT,
  MESSAGE_CREATED_EVENT,
  NOTE_CREATED_EVENT,
  CONVERSATION_CREATED_EVENT,
  CONVERSATION_UPDATED_EVENT,
  CONVERSATION_DELETED_EVENT,
  DRAFT_REVIEW_COMPLETED_EVENT,
  DRAFT_REVIEW_FAILED_EVENT,
  CONVERSATION_AI_TYPING_EVENT,
  CONVERSATION_READ_EVENT,
  NOTIFICATION_EVENT,
  VISITOR_CONVERSATION_STATE_EVENT,
} from './realtimeEventNames.js'
import { toVisitorConversationState } from '../services/conversationViews.js'
import { toStaffMessage, toVisitorMessage } from '../services/messageViews.js'
import { logger } from '../observability/logger.js'

// The realtime port. Services describe what changed as plain data events and hand them to a publisher.
// Only this adapter knows about rooms, Socket.IO event names and the per-audience message views.
//
// Event shapes:
//   { type: 'message.created',      businessId, conversationId, message }   message is a messages row
//   { type: 'note.created',         businessId, conversationId, note }      an internal note (#221), staff room only
//   { type: 'conversation.created', businessId, conversation }              conversation is the public shape
//   { type: 'conversation.updated', businessId, conversation }              conversation is the public shape
//   { type: 'conversation.deleted', businessId, conversationId }            the customer was deleted (#193)
//   { type: 'action_request.changed', businessId, actionRequest }           a new request or a step of one (#236), staff only
//   { type: 'draft.review_completed', businessId, userId, draft }            draft is the draft view (#42)
//   { type: 'draft.review_failed',    businessId, userId, draft }            sent to the author's user room
//   { type: 'staff.notified', businessId, recipientUserId, actorUserId, notification }  to one person, or to all staff
//                                                                           when recipientUserId is null (#224)
//   { type: 'conversation.read', businessId, userId, conversationId }       to the person's own tabs (#224)
//   { type: 'conversation.ai_typing', businessId, conversationId, isTyping } the autopilot is writing (#44)
//   { type: 'widget_session.conversation_started', widgetSessionId, conversationId }  the visitor's first message
//                                                                           created it: their sockets join it (#167)
//   { type: 'visitor.blocked', businessId, conversationId }                 a blocked customer's sockets close (#166)
//   { type: 'session.ended',       sessionId }                              sign-out: that session's sockets close
//   { type: 'user.sessions_ended', userId }                                 role change or removal: all the user's
//                                                                           sockets close (#147)
//
// Publish only after the database transaction has committed, so clients never see rolled-back data.
// publish never throws: the data is already saved, so a failed broadcast is logged and dropped.
export function createSocketRealtimePublisher(socketServer) {
  return {
    publish(events) {
      for (const event of events) {
        try {
          publishSocketEvent(socketServer, event)
        } catch (error) {
          logger.error(`Failed to publish realtime event ${event?.type}:`, error.message)
        }
      }
    },
  }
}

function publishSocketEvent(socketServer, event) {
  switch (event.type) {
    case 'message.created':
      // Staff get senderId. The visitor's room gets the view without it.
      socketServer
        .to(buildConversationRoomName(event.conversationId))
        .emit(MESSAGE_CREATED_EVENT, { conversationId: event.conversationId, message: toStaffMessage(event.message) })
      socketServer
        .to(buildConversationVisitorRoomName(event.conversationId))
        .emit(MESSAGE_CREATED_EVENT, { conversationId: event.conversationId, message: toVisitorMessage(event.message) })
      return
    case 'note.created':
      // Staff room only. Never add the visitor room here.
      socketServer
        .to(buildConversationRoomName(event.conversationId))
        .emit(NOTE_CREATED_EVENT, { conversationId: event.conversationId, note: event.note })
      return
    case 'conversation.created':
      socketServer
        .to(buildBusinessRoomName(event.businessId))
        .emit(CONVERSATION_CREATED_EVENT, { conversation: event.conversation })
      return
    case 'conversation.updated':
      socketServer
        .to(buildBusinessRoomName(event.businessId))
        .emit(CONVERSATION_UPDATED_EVENT, { conversation: event.conversation })
      // The visitor only learns whether the chat is resolved and rated, never who is assigned or why.
      socketServer
        .to(buildConversationVisitorRoomName(event.conversation.id))
        .emit(VISITOR_CONVERSATION_STATE_EVENT, {
          conversationId: event.conversation.id,
          ...toVisitorConversationState(event.conversation),
        })
      return
    case 'conversation.deleted':
      socketServer
        .to(buildBusinessRoomName(event.businessId))
        .emit(CONVERSATION_DELETED_EVENT, { conversationId: event.conversationId })
      return
    case 'action_request.changed':
      socketServer.to(buildBusinessRoomName(event.businessId)).emit(ACTION_REQUEST_CHANGED_EVENT, { actionRequest: event.actionRequest })
      return
    case 'staff.notified': {
      const room = event.recipientUserId ? buildUserRoomName(event.recipientUserId) : buildBusinessRoomName(event.businessId)
      const recipients = socketServer.to(room)
      const others = event.actorUserId ? recipients.except(buildUserRoomName(event.actorUserId)) : recipients
      others.emit(NOTIFICATION_EVENT, event.notification)
      return
    }
    case 'conversation.read':
      socketServer.to(buildUserRoomName(event.userId)).emit(CONVERSATION_READ_EVENT, { conversationId: event.conversationId })
      return
    case 'draft.review_completed':
    case 'draft.review_failed':
      socketServer
        .to(buildUserRoomName(event.userId))
        .emit(event.type === 'draft.review_completed' ? DRAFT_REVIEW_COMPLETED_EVENT : DRAFT_REVIEW_FAILED_EVENT, {
          draftId: event.draft.id,
          revisionId: event.draft.currentRevisionId,
          status: event.draft.status,
          draft: event.draft,
        })
      return
    case 'conversation.ai_typing': {
      // Both audiences see the same payload: it carries no sender ids.
      const typingPayload = { conversationId: event.conversationId, isTyping: event.isTyping }
      socketServer.to(buildConversationRoomName(event.conversationId)).emit(CONVERSATION_AI_TYPING_EVENT, typingPayload)
      socketServer.to(buildConversationVisitorRoomName(event.conversationId)).emit(CONVERSATION_AI_TYPING_EVENT, typingPayload)
      return
    }
    case 'widget_session.conversation_started':
      socketServer
        .in(buildWidgetSessionRoomName(event.widgetSessionId))
        .socketsJoin(buildConversationVisitorRoomName(event.conversationId))
      return
    case 'visitor.blocked':
      socketServer.in(buildConversationVisitorRoomName(event.conversationId)).disconnectSockets(true)
      return
    // Live sockets keep their rooms until they are closed, so ending a session must close them (#147).
    // The client reconnects, and its handshake is refused while it has no live session.
    case 'session.ended':
      socketServer.in(buildSessionRoomName(event.sessionId)).disconnectSockets(true)
      return
    case 'user.sessions_ended':
      socketServer.in(buildUserRoomName(event.userId)).disconnectSockets(true)
      return
    default:
      throw new Error(`Unknown realtime event type: ${event.type}`)
  }
}

// For tests and for code paths that should not broadcast at all.
export const noopRealtimePublisher = {
  publish() {},
}
