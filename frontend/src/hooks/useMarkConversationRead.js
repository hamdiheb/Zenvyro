import { useEffect, useRef } from 'react'
import { useIsPageVisible } from './useIsPageVisible.js'
import { useStaffNotifications } from './useStaffNotifications.jsx'

// Marks the open conversation as read up to its newest message, while the person can really see it (#224).
// messages: the messages on screen, oldest first.
export function useMarkConversationRead(conversationId, messages) {
  const { unreadCounts, markRead } = useStaffNotifications()
  const isPageVisible = useIsPageVisible()
  // The last thing marked. The count can lag behind it, or a message can still be on its way: neither may send it again.
  const lastMarkedReference = useRef('')
  const isUnread = Boolean(unreadCounts[conversationId])
  const newestSequence = messages.at(-1)?.sequenceNumber

  useEffect(() => {
    const marker = `${conversationId}:${newestSequence}`
    if (!isUnread || !newestSequence || !isPageVisible || lastMarkedReference.current === marker) {
      return
    }
    lastMarkedReference.current = marker
    markRead(conversationId, newestSequence)
  }, [conversationId, newestSequence, isUnread, isPageVisible, markRead])
}
