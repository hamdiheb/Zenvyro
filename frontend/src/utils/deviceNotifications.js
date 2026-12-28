import { t } from '../i18n/staffTexts.js'

// The notifications of the computer itself (#224), for when Zenvyro is in the background. Permission belongs to the browser,
// and a page cannot give it back, so switching them off is remembered here, for this browser only.
const STORAGE_KEY = 'zenvyro.deviceNotifications'

function readIsSwitchedOn() {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'on'
  } catch {
    return false
  }
}

function saveIsSwitchedOn(isOn) {
  try {
    localStorage.setItem(STORAGE_KEY, isOn ? 'on' : 'off')
  } catch {
    // Storage is blocked: it stays off.
  }
}

// 'on' | 'off' | 'blocked' (refused in the browser) | 'unsupported'
export function readDeviceNotificationState() {
  if (!('Notification' in window)) {
    return 'unsupported'
  }
  if (Notification.permission === 'denied') {
    return 'blocked'
  }
  return Notification.permission === 'granted' && readIsSwitchedOn() ? 'on' : 'off'
}

// Returns whether it was shown. Phones have Notification but refuse this way of using it.
/** @param {{ title: string, tag: string, onClick?: () => void }} notice */
export function showDeviceNotification({ title, tag, onClick }) {
  if (readDeviceNotificationState() !== 'on') {
    return false
  }
  try {
    const notification = new Notification(title, { body: t('Open Zenvyro to answer.'), tag })
    notification.onclick = () => {
      window.focus()
      notification.close()
      onClick?.()
    }
    return true
  } catch {
    return false
  }
}

// Asks the browser for permission and shows a first one as proof. Returns the new state.
export async function switchOnDeviceNotifications() {
  if (readDeviceNotificationState() === 'unsupported') {
    return 'unsupported'
  }
  if ((await Notification.requestPermission()) !== 'granted') {
    return readDeviceNotificationState()
  }
  saveIsSwitchedOn(true)
  if (!showDeviceNotification({ title: t('Notifications are on.'), tag: 'switched-on' })) {
    saveIsSwitchedOn(false)
    return 'unsupported'
  }
  return 'on'
}

export function switchOffDeviceNotifications() {
  saveIsSwitchedOn(false)
  return readDeviceNotificationState()
}
