import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useMatch, useNavigate } from 'react-router-dom'
import { t } from '../i18n/staffTexts.js'
import { getNotificationSettings, updateNotificationSettings } from '../api/accountApi.js'
import { getUnreadCounts, markConversationRead } from '../api/conversationsApi.js'
import { showDeviceNotification } from '../utils/deviceNotifications.js'
import { CONVERSATION_READ_EVENT, NOTIFICATION_CREATED_EVENT } from './realtimeEventNames.js'
import { useConversationChanges } from './useConversationChanges.js'
import { useRealtimeEventListener, useRealtimeSocket } from './useRealtimeSocket.js'
import { useStaffPresence } from './useStaffPresence.js'
import { useToast } from './useToast.jsx'

// The setting that switches each kind of notice off, and its words. The version for the computer's own notifications
// leaves the customer's name out: those can show on a locked or shared screen.
const NOTICE_KINDS = {
  conversation_started: {
    setting: 'newConversations',
    describe: (customerName) => t('New conversation from {{customerName}}.', { customerName }),
    deviceText: t('A new conversation has started.'),
  },
  needs_person: {
    setting: 'needsPerson',
    describe: (customerName) => t('{{customerName}} needs a person.', { customerName }),
    deviceText: t('A customer needs a person.'),
  },
  assigned: {
    setting: 'assignments',
    describe: (customerName) => t('The conversation with {{customerName}} was assigned to you.', { customerName }),
    deviceText: t('A conversation was assigned to you.'),
  },
  // Action requests (#236).
  action_requested: {
    setting: 'needsPerson',
    describe: (customerName) => t('A request for {{customerName}} waits for a decision.', { customerName }),
    deviceText: t('A request waits for a decision.'),
  },
  action_approved: {
    setting: 'assignments',
    describe: (customerName) => t('Your request for {{customerName}} was approved.', { customerName }),
    deviceText: t('Your request was approved.'),
  },
  action_rejected: {
    setting: 'assignments',
    describe: (customerName) => t('Your request for {{customerName}} was rejected.', { customerName }),
    deviceText: t('Your request was rejected.'),
  },
}
/**
 * @type {{ unreadCounts: Record<string, number>, onlineUserIds: Set<string>, settings: any, settingsErrorMessage: string,
 *   changeSetting: (settingName: string, isOn: boolean) => Promise<void>,
 *   markRead: (conversationId: string, lastReadSequence: number) => void }}
 */
const NO_NOTIFICATIONS = {
  unreadCounts: {},
  onlineUserIds: new Set(),
  settings: null,
  settingsErrorMessage: '',
  changeSetting: async () => {},
  markRead: () => {},
}
const StaffNotificationsContext = createContext(NO_NOTIFICATIONS)

// Around every staff page (#224): shows live notices, and keeps the unread counts and the person's notification settings.
export function StaffNotificationsProvider({ children }) {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const realtimeSocket = useRealtimeSocket()
  const onlineUserIds = useStaffPresence(realtimeSocket)
  const openConversationId = useMatch('/agent/conversations/:conversationId')?.params.conversationId
  const [unreadCounts, setUnreadCounts] = useState(/** @type {Record<string, number>} */ ({}))
  const [settings, setSettings] = useState(null)
  const [settingsErrorMessage, setSettingsErrorMessage] = useState('')

  const loadUnreadCounts = useCallback(async () => {
    try {
      const response = await getUnreadCounts()
      setUnreadCounts(response.unreadCounts ?? {})
    } catch {
      // The counts are a hint; a failed load just keeps the last ones.
    }
  }, [])

  useEffect(() => {
    const firstLoadId = setTimeout(loadUnreadCounts, 0)
    return () => clearTimeout(firstLoadId)
  }, [loadUnreadCounts])
  useConversationChanges(loadUnreadCounts)
  // Read in another tab.
  useRealtimeEventListener(realtimeSocket, CONVERSATION_READ_EVENT, loadUnreadCounts)

  useEffect(() => {
    let isCancelled = false
    getNotificationSettings()
      .then((response) => !isCancelled && setSettings(response.notifications))
      .catch((error) => !isCancelled && setSettingsErrorMessage(error.message))
    return () => {
      isCancelled = true
    }
  }, [])

  // Throws when it was not saved.
  const changeSetting = useCallback(async (settingName, isOn) => {
    const response = await updateNotificationSettings({ [settingName]: isOn })
    setSettings(response.notifications)
  }, [])

  const markRead = useCallback(async (/** @type {string} */ conversationId, /** @type {number} */ lastReadSequence) => {
    setUnreadCounts(({ [conversationId]: _readCount, ...otherCounts }) => otherCounts)
    try {
      await markConversationRead(conversationId, lastReadSequence)
    } catch {
      // Still unread on the server: the next load of the counts shows it again.
    }
  }, [])

  useRealtimeEventListener(realtimeSocket, NOTIFICATION_CREATED_EVENT, ({ kind, conversationId, customerName }) => {
    const noticeKind = NOTICE_KINDS[kind]
    // Until the settings are loaded every notice shows: one too many is better than a customer nobody noticed.
    if (!noticeKind || settings?.[noticeKind.setting] === false) {
      return
    }
    const openConversation = () => navigate(`/agent/conversations/${conversationId}`)
    if (document.visibilityState === 'hidden') {
      showDeviceNotification({
        title: noticeKind.deviceText,
        // One per conversation and kind, however many tabs are open.
        tag: `${conversationId}:${kind}`,
        onClick: openConversation,
      })
    }
    if (document.visibilityState === 'hidden' || conversationId !== openConversationId) {
      showToast({
        message: noticeKind.describe(customerName || t('Website visitor')),
        action: { label: t('Open', { context: 'button' }), onClick: openConversation },
      })
    }
  })

  const notifications = useMemo(
    () => ({ unreadCounts, onlineUserIds, settings, settingsErrorMessage, changeSetting, markRead }),
    [unreadCounts, onlineUserIds, settings, settingsErrorMessage, changeSetting, markRead],
  )
  return <StaffNotificationsContext.Provider value={notifications}>{children}</StaffNotificationsContext.Provider>
}

// { unreadCounts: { [conversationId]: number }, onlineUserIds (a Set, #232), settings (null until loaded), settingsErrorMessage, changeSetting, markRead }
export function useStaffNotifications() {
  return useContext(StaffNotificationsContext)
}
