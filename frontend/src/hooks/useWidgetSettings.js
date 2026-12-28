import { useCallback, useEffect, useState } from 'react'
import { getWidgetSettings } from '../api/widgetApi.js'

// How the business wants the chat to look and behave (#208), as the widget settings endpoint answers it. Until it
// answers, and when it cannot be reached, the chat uses its own defaults. refresh asks again: whether the team is
// online changes during the day.
/** @type {Readonly<Record<string, any>>} */
const DEFAULT_SETTINGS = Object.freeze({
  businessName: null,
  privacyNoticeUrl: null,
  brandColor: null,
  position: 'right',
  greeting: null,
  launcherText: null,
  replyTimeText: null,
  requireName: false,
  requireEmail: false,
  offlineMessage: null,
  showOnlineStatus: true,
  emailReplies: false,
  showHelpCenter: false,
  isOnline: true,
})
const REFRESH_INTERVAL_MILLISECONDS = 5 * 60_000

export function useWidgetSettings(widgetKey) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)

  const refresh = useCallback(async () => {
    try {
      const { business, widget } = await getWidgetSettings(widgetKey)
      setSettings({
        ...DEFAULT_SETTINGS,
        ...widget,
        businessName: business?.name ?? null,
        privacyNoticeUrl: business?.privacyNoticeUrl ?? null,
      })
    } catch {
      // The chat still works without them.
    }
  }, [widgetKey])

  useEffect(() => {
    const firstLoadId = setTimeout(refresh, 0)
    const intervalId = setInterval(refresh, REFRESH_INTERVAL_MILLISECONDS)
    return () => {
      clearTimeout(firstLoadId)
      clearInterval(intervalId)
    }
  }, [refresh])

  return { settings, refreshSettings: refresh }
}
