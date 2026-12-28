import { useEffect, useState } from 'react'
import { STAFF_PRESENCE_EVENT } from './realtimeEventNames.js'

const NOBODY = new Set()

// The ids of the team members who have the app open now (#232). The server sends the list to each new connection and
// after every change. Without a connection nobody is known to be online, not even the person looking.
export function useStaffPresence(realtimeSocket) {
  const [onlineUserIds, setOnlineUserIds] = useState(/** @type {Set<string>} */ (NOBODY))

  useEffect(() => {
    if (!realtimeSocket) {
      return undefined
    }
    const storePresence = (presenceEvent) => setOnlineUserIds(new Set(presenceEvent.onlineUserIds))
    const forgetPresence = () => setOnlineUserIds(NOBODY)
    realtimeSocket.on(STAFF_PRESENCE_EVENT, storePresence)
    realtimeSocket.on('disconnect', forgetPresence)
    return () => {
      realtimeSocket.off(STAFF_PRESENCE_EVENT, storePresence)
      realtimeSocket.off('disconnect', forgetPresence)
    }
  }, [realtimeSocket])

  return onlineUserIds
}
