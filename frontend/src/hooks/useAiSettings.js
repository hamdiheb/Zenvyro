import { useCallback, useEffect, useState } from 'react'
import { getAiSettings } from '../api/businessSettingsApi.js'

// The business's AI settings. The inbox reads handBackPolicy and copilotBypassPolicy from it to hide
// controls a role may not use; the server still has the final say (403).
export function useAiSettings() {
  const [settings, setSettings] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')

  const loadSettings = useCallback(async () => {
    try {
      const settingsResponse = await getAiSettings()
      setSettings(settingsResponse.settings)
      setErrorMessage('')
    } catch (error) {
      setErrorMessage(error.message)
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    let isCancelled = false
    getAiSettings()
      .then((settingsResponse) => {
        if (!isCancelled) {
          setSettings(settingsResponse.settings)
        }
      })
      .catch((error) => {
        if (!isCancelled) {
          setErrorMessage(error.message)
        }
      })
      .finally(() => {
        if (!isCancelled) {
          setIsLoading(false)
        }
      })
    return () => {
      isCancelled = true
    }
  }, [])

  return { settings, setSettings, isLoading, errorMessage, reloadSettings: loadSettings }
}
