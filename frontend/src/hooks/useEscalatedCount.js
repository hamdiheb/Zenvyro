import { useCallback, useEffect, useState } from 'react'
import { countConversations } from '../api/conversationsApi.js'
import { useConversationChanges } from './useConversationChanges.js'

// How many conversations are escalated now, for the red badge on the sidebar's Escalated item.
export function useEscalatedCount() {
  const [escalatedCount, setEscalatedCount] = useState(0)

  const loadCount = useCallback(async () => {
    try {
      const { counts } = await countConversations()
      setEscalatedCount(counts.escalated)
    } catch {
      // The badge is a hint; a failed load just keeps the last count.
    }
  }, [])

  useEffect(() => {
    const firstLoadId = setTimeout(loadCount, 0)
    return () => clearTimeout(firstLoadId)
  }, [loadCount])

  useConversationChanges(loadCount)

  return { escalatedCount }
}
