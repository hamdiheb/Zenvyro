import { useEffect, useState } from 'react'
import { useRealtimeEventListener } from './useRealtimeSocket.js'
import { CONVERSATION_AI_TYPING_EVENT, MESSAGE_CREATED_EVENT } from './realtimeEventNames.js'

// If the "typing" end never arrives (a lost socket event), the indicator goes away on its own.
const AI_TYPING_TIMEOUT_MILLISECONDS = 45_000

// Whether the AI is writing a reply in the open conversation. The server sends conversation:ai_typing to the
// conversation's room, which the inbox joins for the selected conversation only. Keyed by conversation id, so
// switching conversations never shows another conversation's typing.
export function useAiTyping(realtimeSocket, conversationId) {
  const [typingConversationId, setTypingConversationId] = useState(null)

  useRealtimeEventListener(realtimeSocket, CONVERSATION_AI_TYPING_EVENT, (realtimeEvent) => {
    if (realtimeEvent?.isTyping) {
      setTypingConversationId(realtimeEvent.conversationId)
    } else {
      setTypingConversationId((currentId) => (currentId === realtimeEvent?.conversationId ? null : currentId))
    }
  })

  // The reply (or the holding message of an escalation) ends the typing.
  useRealtimeEventListener(realtimeSocket, MESSAGE_CREATED_EVENT, (realtimeEvent) => {
    if (realtimeEvent?.message?.senderType !== 'customer') {
      setTypingConversationId((currentId) => (currentId === realtimeEvent?.conversationId ? null : currentId))
    }
  })

  useEffect(() => {
    if (!typingConversationId) {
      return undefined
    }
    const typingTimeoutId = setTimeout(() => setTypingConversationId(null), AI_TYPING_TIMEOUT_MILLISECONDS)
    return () => clearTimeout(typingTimeoutId)
  }, [typingConversationId])

  return Boolean(conversationId) && typingConversationId === conversationId
}
