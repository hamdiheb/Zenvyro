import { buildConversationRoomName, buildConversationVisitorRoomName } from './conversationRoomNames.js'
import { AGENT_TYPING_EVENT, CONVERSATION_LEAVE_EVENT, STAFF_TYPING_EVENT } from './realtimeEventNames.js'

// The page repeats its event every few seconds while the person types. Without one, the sign goes away.
export const TYPING_TIMEOUT_MILLISECONDS = 8_000

// Tells the visitor that someone of the business is writing a reply (#232). Never who: the visitor gets
// { conversationId, isTyping } only. Nothing is stored, and only a change is sent on.
export function registerAgentTyping(socket, { timeoutMilliseconds = TYPING_TIMEOUT_MILLISECONDS } = {}) {
  let typingConversationId = null
  let timeoutId = null

  const tellVisitor = (conversationId, isTyping) =>
    socket.to(buildConversationVisitorRoomName(conversationId)).emit(AGENT_TYPING_EVENT, { conversationId, isTyping })

  function stop() {
    clearTimeout(timeoutId)
    if (typingConversationId) {
      tellVisitor(typingConversationId, false)
      typingConversationId = null
    }
  }

  socket.on(STAFF_TYPING_EVENT, (typingEvent) => {
    const conversationId = typingEvent?.conversationId
    // Being in the staff room is the permission: joining it checked that the conversation is the business's own.
    if (typeof conversationId !== 'string' || !socket.rooms.has(buildConversationRoomName(conversationId))) {
      return
    }
    if (typingEvent.isTyping !== true) {
      if (typingConversationId === conversationId) {
        stop()
      }
      return
    }
    if (typingConversationId !== conversationId) {
      stop()
      typingConversationId = conversationId
      tellVisitor(conversationId, true)
    }
    clearTimeout(timeoutId)
    timeoutId = setTimeout(stop, timeoutMilliseconds)
    timeoutId.unref?.()
  })
  socket.on(CONVERSATION_LEAVE_EVENT, (leaveRequest) => {
    if (leaveRequest?.conversationId === typingConversationId) {
      stop()
    }
  })
  socket.on('disconnecting', stop)
}
