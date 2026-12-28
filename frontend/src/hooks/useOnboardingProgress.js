import { useCallback, useEffect, useState } from 'react'
import { getOnboarding, setChecklistDismissed } from '../api/onboardingApi.js'

// The setup checklist from the server (#241). onboarding is null while it loads or when it cannot be read: the page then
// shows no checklist, never a wrong tick. dismiss hides it at once and shows it again when saving fails (it throws).
export function useOnboardingProgress() {
  const [onboarding, setOnboarding] = useState(/** @type {any} */ (null))

  useEffect(() => {
    let isCancelled = false
    getOnboarding()
      .then((response) => !isCancelled && setOnboarding(response.onboarding))
      .catch(() => {})
    return () => {
      isCancelled = true
    }
  }, [])

  const dismiss = useCallback(async () => {
    const showDismissed = (isDismissed) => setOnboarding((current) => ({ ...current, isDismissed }))
    showDismissed(true)
    try {
      await setChecklistDismissed(true)
    } catch (error) {
      showDismissed(false)
      throw error
    }
  }, [])

  return { onboarding, dismiss }
}
