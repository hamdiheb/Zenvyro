import { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { fetchCurrentUser } from '../api/authenticationApi.js'
import {
  CONVERSATION_JOIN_EVENT,
  CONVERSATION_LEAVE_EVENT,
  MESSAGE_CREATED_EVENT,
} from './realtimeEventNames.js'

// One shared staff socket for the whole app. It authenticates with the same HttpOnly cookie as REST,
// which works because Vite (dev) and Vercel (deployed) proxy /socket.io on the same origin. It is
// created on first use and closed on sign-out, so a new session's cookie is used on the next connect.
// addTrailingSlash: false because Vercel drops that slash when proxying, and the server matches /socket.io.
let sharedStaffSocket = null

const UNAUTHORIZED_STATUS_CODE = 401
export const SOCKET_RETRY_DELAY_MILLISECONDS = 5_000

// Socket.IO reconnects by itself after a network problem, but not after the server refused or closed the socket.
// Refused: usually because the session ended (#161), but also when the server could not check it. Asking the API
// settles it: a 401 there ends the session for the whole app (api/staffSession.js), anything else means try again.
async function handleConnectError(staffSocket) {
  if (staffSocket.active) {
    return
  }
  try {
    await fetchCurrentUser()
  } catch (error) {
    if (error.statusCode === UNAUTHORIZED_STATUS_CODE) {
      return
    }
  }
  setTimeout(() => {
    if (staffSocket === sharedStaffSocket) {
      staffSocket.connect()
    }
  }, SOCKET_RETRY_DELAY_MILLISECONDS)
}

// The server closes a socket when its session ends. Connecting once more either works (the session is fine) or is
// refused, which handleConnectError deals with.
function handleDisconnect(staffSocket, reason) {
  if (reason === 'io server disconnect' && staffSocket === sharedStaffSocket) {
    staffSocket.connect()
  }
}

function getStaffSocket() {
  if (!sharedStaffSocket) {
    const staffSocket = io({ withCredentials: true, addTrailingSlash: false })
    staffSocket.on('connect_error', () => handleConnectError(staffSocket))
    staffSocket.on('disconnect', (reason) => handleDisconnect(staffSocket, reason))
    sharedStaffSocket = staffSocket
  }
  return sharedStaffSocket
}

export function disconnectStaffSocket() {
  if (sharedStaffSocket) {
    sharedStaffSocket.disconnect()
    sharedStaffSocket = null
  }
}

export function useRealtimeSocket() {
  const [staffSocket] = useState(getStaffSocket)
  return staffSocket
}

// Joins the open conversation's room (and leaves it on change). Re-joins after a reconnect,
// because the server forgets room membership when a socket drops.
// onJoined({ isRejoin }) runs once live messages arrive: anything older must be asked for (#193).
export function useConversationRoom(realtimeSocket, conversationId, onJoined) {
  const onJoinedReference = useRef(onJoined)

  useEffect(() => {
    onJoinedReference.current = onJoined
  })

  useEffect(() => {
    if (!realtimeSocket || !conversationId) {
      return undefined
    }
    let isLeft = false
    let hasJoined = false
    const joinRoom = () =>
      realtimeSocket.emit(CONVERSATION_JOIN_EVENT, { conversationId }, (acknowledgement) => {
        if (isLeft || !acknowledgement?.isSuccessful) {
          return
        }
        onJoinedReference.current?.({ isRejoin: hasJoined })
        hasJoined = true
      })
    // Without a connection the 'connect' event below joins.
    if (realtimeSocket.connected) {
      joinRoom()
    }
    realtimeSocket.on('connect', joinRoom)
    return () => {
      isLeft = true
      realtimeSocket.off('connect', joinRoom)
      realtimeSocket.emit(CONVERSATION_LEAVE_EVENT, { conversationId })
    }
  }, [realtimeSocket, conversationId])
}

// Calls onRealtimeEvent(payload) for every eventName event. The latest callback is kept in a ref
// so the listener is attached only once per socket.
export function useRealtimeEventListener(realtimeSocket, eventName, onRealtimeEvent) {
  const callbackReference = useRef(onRealtimeEvent)

  useEffect(() => {
    callbackReference.current = onRealtimeEvent
  })

  useEffect(() => {
    if (!realtimeSocket) {
      return undefined
    }
    const handleRealtimeEvent = (realtimeEvent) => callbackReference.current(realtimeEvent)
    realtimeSocket.on(eventName, handleRealtimeEvent)
    return () => realtimeSocket.off(eventName, handleRealtimeEvent)
  }, [realtimeSocket, eventName])
}

// Calls onMessageCreated({ conversationId, message }) for every message:created event.
export function useMessageCreatedListener(realtimeSocket, onMessageCreated) {
  useRealtimeEventListener(realtimeSocket, MESSAGE_CREATED_EVENT, onMessageCreated)
}
