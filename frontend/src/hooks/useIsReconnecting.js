import { useEffect, useState } from 'react'

// Short drops and the first connect are not worth a banner.
export const RECONNECTING_NOTICE_DELAY_MILLISECONDS = 2_000

// Calls onChange(true) when the socket has been away for a moment, and onChange(false) when it is back.
// Returns the function that stops watching.
export function watchReconnecting(realtimeSocket, onChange) {
  let noticeTimeoutId = null
  const handleAway = () => {
    noticeTimeoutId ??= setTimeout(() => onChange(true), RECONNECTING_NOTICE_DELAY_MILLISECONDS)
  }
  const handleBack = () => {
    clearTimeout(noticeTimeoutId)
    noticeTimeoutId = null
    onChange(false)
  }
  if (!realtimeSocket.connected) {
    handleAway()
  }
  realtimeSocket.on('disconnect', handleAway)
  realtimeSocket.on('connect', handleBack)
  return () => {
    clearTimeout(noticeTimeoutId)
    realtimeSocket.off('disconnect', handleAway)
    realtimeSocket.off('connect', handleBack)
  }
}

export function useIsReconnecting(realtimeSocket) {
  const [isReconnecting, setIsReconnecting] = useState(false)
  useEffect(() => watchReconnecting(realtimeSocket, setIsReconnecting), [realtimeSocket])
  return isReconnecting
}
