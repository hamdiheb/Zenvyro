import { buildBusinessRoomName } from './conversationRoomNames.js'
import { STAFF_PRESENCE_EVENT } from './realtimeEventNames.js'

// How long someone stays online after their last connection closed: a page reload or a short network drop does not show.
export const PRESENCE_GRACE_MILLISECONDS = 10_000

// Who of each business has the staff app open (#232). Kept in memory, never stored: it says who is here now, not when
// people work. A change goes to the staff of that business as { onlineUserIds }, and each new connection gets the list.
//
// Each process knows only its own sockets. With several API processes (#242) the lists must be shared between them; not
// with Socket.IO's fetchSockets, which would send every socket's handshake, cookies included, through the adapter.
export function createStaffPresence(socketServer, { graceMilliseconds = PRESENCE_GRACE_MILLISECONDS } = {}) {
  // businessId -> userId -> { socketCount, leaveTimer }
  const businesses = new Map()

  const listOnlineUserIds = (businessId) => [...(businesses.get(businessId)?.keys() ?? [])]
  const broadcast = (businessId) =>
    socketServer.local.to(buildBusinessRoomName(businessId)).emit(STAFF_PRESENCE_EVENT, { onlineUserIds: listOnlineUserIds(businessId) })

  function leave(businessId, userId) {
    const people = businesses.get(businessId)
    people.delete(userId)
    if (people.size === 0) {
      businesses.delete(businessId)
    }
    broadcast(businessId)
  }

  // Call after the socket joined its business's room.
  function addSocket(socket) {
    const { id: userId, businessId } = socket.data.authenticatedUser
    const people = businesses.get(businessId) ?? new Map()
    businesses.set(businessId, people)
    const person = people.get(userId)
    if (person) {
      clearTimeout(person.leaveTimer)
      person.socketCount += 1
      socket.emit(STAFF_PRESENCE_EVENT, { onlineUserIds: listOnlineUserIds(businessId) })
    } else {
      people.set(userId, { socketCount: 1, leaveTimer: null })
      broadcast(businessId)
    }

    socket.on('disconnect', () => {
      const current = people.get(userId)
      current.socketCount -= 1
      if (current.socketCount === 0) {
        current.leaveTimer = setTimeout(() => leave(businessId, userId), graceMilliseconds)
        current.leaveTimer.unref?.()
      }
    })
  }

  return { addSocket }
}
