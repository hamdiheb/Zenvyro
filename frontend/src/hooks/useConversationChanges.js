import { CONVERSATION_CREATED_EVENT, CONVERSATION_DELETED_EVENT, CONVERSATION_UPDATED_EVENT } from './realtimeEventNames.js'
import { useRealtimeEventListener, useRealtimeSocket } from './useRealtimeSocket.js'
import { useThrottledCallback } from './useThrottledCallback.js'

const RELOAD_INTERVAL_MILLISECONDS = 1_000

// Calls onChange when any conversation of the business changes, and when the connection comes back (changes may
// have been missed). Many changes at once give one call per second.
export function useConversationChanges(onChange) {
  const realtimeSocket = useRealtimeSocket()
  const handleChange = useThrottledCallback(onChange, RELOAD_INTERVAL_MILLISECONDS)
  useRealtimeEventListener(realtimeSocket, CONVERSATION_CREATED_EVENT, handleChange)
  useRealtimeEventListener(realtimeSocket, CONVERSATION_UPDATED_EVENT, handleChange)
  useRealtimeEventListener(realtimeSocket, CONVERSATION_DELETED_EVENT, handleChange)
  useRealtimeEventListener(realtimeSocket, 'connect', handleChange)
}
