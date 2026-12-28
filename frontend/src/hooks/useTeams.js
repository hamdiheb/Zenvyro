import { useCallback, useEffect, useState } from 'react'
import { listTeams } from '../api/teamsApi.js'

// The teams of the workspace (#230), for the inbox and the team page. reload asks again after a change.
export function useTeams() {
  const [state, setState] = useState({ teams: [], isLoading: true, errorMessage: '' })
  const [reloadCount, setReloadCount] = useState(0)

  useEffect(() => {
    let isCancelled = false
    listTeams()
      .then((response) => !isCancelled && setState({ teams: response.teams, isLoading: false, errorMessage: '' }))
      .catch((error) => !isCancelled && setState((current) => ({ ...current, isLoading: false, errorMessage: error.message })))
    return () => {
      isCancelled = true
    }
  }, [reloadCount])

  const reload = useCallback(() => setReloadCount((count) => count + 1), [])

  return { ...state, reload }
}
