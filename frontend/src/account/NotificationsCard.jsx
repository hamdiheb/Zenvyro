import { useState } from 'react'
import { Card } from '../components/ui/Card'
import { SkeletonRows } from '../components/ui/Skeleton'
import { Switch } from '../components/ui/Switch'
import { useStaffNotifications } from '../hooks/useStaffNotifications.jsx'
import { useToast } from '../hooks/useToast.jsx'
import {
  readDeviceNotificationState,
  switchOffDeviceNotifications,
  switchOnDeviceNotifications,
} from '../utils/deviceNotifications.js'
import styles from './AccountPage.module.css'

const SETTINGS = [
  { name: 'newConversations', label: 'New conversations', hint: 'When a visitor starts one that a person answers.' },
  { name: 'needsPerson', label: 'A customer needs a person', hint: 'When the AI hands over, a colleague escalates, or a request waits for a decision.' },
  { name: 'assignments', label: 'Assigned to me', hint: 'When you get a conversation, or an answer to a request you made.' },
  {
    name: 'escalationEmails',
    label: 'Email when nobody answers',
    hint: 'When a customer has needed a person for 2 minutes. At most one email every 10 minutes.',
  },
]
const DEVICE_HINTS = {
  on: 'Shown while Zenvyro is open in the background. Without customer names.',
  off: 'Shown while Zenvyro is open in the background. Your browser asks for permission.',
  blocked: 'Blocked in this browser. Allow notifications for this site in the browser settings, then reload the page.',
  unsupported: 'This browser cannot show them. Use Zenvyro on a computer.',
}

function SettingRow({ label, hint, isChecked, onChange, disabled }) {
  return (
    <li className={styles.settingRow}>
      <div>
        <p className={styles.settingLabel}>{label}</p>
        <p className={styles.settingHint}>{hint}</p>
      </div>
      <Switch label={label} isChecked={isChecked} onChange={onChange} disabled={disabled} />
    </li>
  )
}

// What this person is told about, and how (#224).
export function NotificationsCard() {
  const { settings, settingsErrorMessage, changeSetting } = useStaffNotifications()
  const { showToast } = useToast()
  const [savingName, setSavingName] = useState('')
  const [deviceState, setDeviceState] = useState(readDeviceNotificationState)

  const save = async (settingName, isOn) => {
    setSavingName(settingName)
    try {
      await changeSetting(settingName, isOn)
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setSavingName('')
    }
  }

  return (
    <Card title="Notifications" subtitle="What Zenvyro tells you about. Your team is not affected.">
      {!settings && settingsErrorMessage && (
        <p className={styles.errorText} role="alert">
          {settingsErrorMessage}
        </p>
      )}
      {!settings && !settingsErrorMessage && <SkeletonRows />}
      {settings && (
        <ul className={styles.settingList}>
          {SETTINGS.map(({ name, label, hint }) => (
            <SettingRow
              key={name}
              label={label}
              hint={hint}
              isChecked={Boolean(settings[name])}
              onChange={(isOn) => save(name, isOn)}
              disabled={savingName !== ''}
            />
          ))}
          <SettingRow
            label="Notifications on this device"
            hint={DEVICE_HINTS[deviceState]}
            isChecked={deviceState === 'on'}
            onChange={async (isOn) =>
              setDeviceState(isOn ? await switchOnDeviceNotifications() : switchOffDeviceNotifications())
            }
            disabled={deviceState === 'blocked' || deviceState === 'unsupported'}
          />
        </ul>
      )}
    </Card>
  )
}
