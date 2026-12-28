import { useCallback, useEffect, useRef } from 'react'
import { STAFF_TYPING_EVENT } from './realtimeEventNames.js'

// The server stops the sign after 8 seconds without a repeat.
const REPEAT_MILLISECONDS = 3_000
const PAUSE_MILLISECONDS = 4_000

// Tells the visitor of the open conversation that someone writes a reply (#232). Call the returned function with the
// text on every change: an empty text, or a pause, ends it. The text itself never leaves the page.
export function useReplyTyping(realtimeSocket, conversationId) {
  const lastSentAtReference = useRef(0)
  const pauseTimeoutReference = useRef(null)

  const stop = useCallback(() => {
    clearTimeout(pauseTimeoutReference.current)
    if (lastSentAtReference.current > 0) {
      lastSentAtReference.current = 0
      realtimeSocket.emit(STAFF_TYPING_EVENT, { conversationId, isTyping: false })
    }
  }, [realtimeSocket, conversationId])

  // Another conversation, or the page closes.
  useEffect(() => stop, [stop])

  return useCallback(
    (text) => {
      // Without a connection Socket.IO would keep the event and send it much later.
      if (!text.trim() || !realtimeSocket.connected) {
        stop()
        return
      }
      if (Date.now() - lastSentAtReference.current >= REPEAT_MILLISECONDS) {
        lastSentAtReference.current = Date.now()
        realtimeSocket.emit(STAFF_TYPING_EVENT, { conversationId, isTyping: true })
      }
      clearTimeout(pauseTimeoutReference.current)
      pauseTimeoutReference.current = setTimeout(stop, PAUSE_MILLISECONDS)
    },
    [realtimeSocket, conversationId, stop],
  )
}
