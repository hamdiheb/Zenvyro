import { useCallback, useEffect, useState } from 'react'
import { listCannedResponses } from '../api/cannedResponsesApi.js'

// The business's canned responses (#222), for the dashboard page and for the "/" menu in the composer.
// The page calls reload after a change.
export function useCannedResponses() {
  const [state, setState] = useState({ cannedResponses: [], isLoading: true, errorMessage: '' })
  const [reloadCount, setReloadCount] = useState(0)

  useEffect(() => {
    let isCancelled = false
    listCannedResponses()
      .then((response) => {
        if (!isCancelled) {
          setState({ cannedResponses: response.cannedResponses, isLoading: false, errorMessage: '' })
        }
      })
      .catch((error) => {
        if (!isCancelled) {
          setState({ cannedResponses: [], isLoading: false, errorMessage: error.message })
        }
      })
    return () => {
      isCancelled = true
    }
  }, [reloadCount])

  const reload = useCallback(() => setReloadCount((count) => count + 1), [])
  return { ...state, reload }
}
