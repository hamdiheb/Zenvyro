import { useCallback, useEffect, useState } from 'react'
import { listConfigVersions } from '../api/businessConfigVersionsApi.js'

// The configuration history, newest first.
export function useConfigVersions() {
  const [versionsState, setVersionsState] = useState({ versions: [], isLoading: true, errorMessage: '' })

  const loadVersions = useCallback(async () => {
    try {
      const versionsResponse = await listConfigVersions()
      setVersionsState({ versions: versionsResponse.configVersions, isLoading: false, errorMessage: '' })
    } catch (error) {
      setVersionsState({ versions: [], isLoading: false, errorMessage: error.message })
    }
  }, [])

  useEffect(() => {
    const firstLoadId = setTimeout(loadVersions, 0)
    return () => clearTimeout(firstLoadId)
  }, [loadVersions])

  return { ...versionsState, reloadVersions: loadVersions }
}
