import { useEffect, useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { t } from '../i18n/staffTexts.js'
import { getWidgetAppearance, saveWidgetAppearance } from '../api/businessApi.js'
import { useToast } from '../hooks/useToast.jsx'
import { buildBrandStyle, isBrandColor } from '../utils/brandColor.js'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Select } from '../components/ui/Select'
import { SkeletonRows } from '../components/ui/Skeleton'
import { Switch } from '../components/ui/Switch'
import { TextArea } from '../components/ui/TextArea'
import { TextInput } from '../components/ui/TextInput'
import styles from './WidgetAppearanceCard.module.css'

const DAYS = [
  { name: 'monday', label: t('Monday') },
  { name: 'tuesday', label: t('Tuesday') },
  { name: 'wednesday', label: t('Wednesday') },
  { name: 'thursday', label: t('Thursday') },
  { name: 'friday', label: t('Friday') },
  { name: 'saturday', label: t('Saturday') },
  { name: 'sunday', label: t('Sunday') },
]
const WORKING_WEEK = Object.fromEntries(
  DAYS.map(({ name }, index) => [name, index < 5 ? { open: '09:00', close: '18:00' } : null]),
)
const POSITION_OPTIONS = [
  { value: 'right', label: t('Bottom right') },
  { value: 'left', label: t('Bottom left') },
]

function readBrowserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

function listTimeZones() {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return []
  }
}

// What the visitor sees of the chat, as a small picture that follows the colour and the words.
function Preview({ settings }) {
  const brandStyle = buildBrandStyle(settings.brandColor) ?? undefined
  return (
    <div className={`${styles.preview} ${settings.position === 'left' ? styles.previewLeft : ''}`} style={brandStyle} aria-hidden="true">
      <div className={styles.previewHeader}>
        <strong>{t('Your business')}</strong>
        <span>{settings.replyTimeText || (settings.showOnlineStatus ? t('Online') : '')}</span>
      </div>
      <p className={styles.previewGreeting}>{settings.greeting || t('Hi! Welcome. How can we help you today?')}</p>
      <span className={styles.previewLauncher}>
        <MessageCircle size={18} />
        {settings.launcherText && <span>{settings.launcherText}</span>}
      </span>
    </div>
  )
}

// How the chat looks, what it says and when the team is available (#208).
export function WidgetAppearanceCard() {
  const { showToast } = useToast()
  const [saved, setSaved] = useState(null)
  const [draft, setDraft] = useState(null)
  const [loadErrorMessage, setLoadErrorMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    let isCancelled = false
    getWidgetAppearance()
      .then(({ settings }) => {
        if (isCancelled) {
          return
        }
        // Until someone chooses, the time zone is the one of this computer.
        const loaded = { ...settings, timezone: settings.timezone === 'UTC' && !settings.businessHours ? readBrowserTimeZone() : settings.timezone }
        setSaved(loaded)
        setDraft(loaded)
      })
      .catch((error) => !isCancelled && setLoadErrorMessage(error.message))
    return () => {
      isCancelled = true
    }
  }, [])

  const subtitle = t('The colour, words and opening hours of the chat on your website.')
  if (!draft) {
    return (
      <Card title={t('Look and availability')} subtitle={subtitle}>
        {loadErrorMessage ? <p role="alert">{loadErrorMessage}</p> : <SkeletonRows />}
      </Card>
    )
  }

  const change = (changes) => {
    setDraft((current) => ({ ...current, ...changes }))
    setErrorMessage('')
  }
  const changeDay = (dayName, day) => change({ businessHours: { ...draft.businessHours, [dayName]: day } })
  const isColorInvalid = draft.brandColor !== null && draft.brandColor !== '' && !isBrandColor(draft.brandColor)
  const isUnchanged = JSON.stringify(draft) === JSON.stringify(saved)

  const submit = async (event) => {
    event.preventDefault()
    if (isColorInvalid) {
      return
    }
    setIsSaving(true)
    try {
      const { settings } = await saveWidgetAppearance({ ...draft, brandColor: draft.brandColor || null })
      setSaved(settings)
      setDraft(settings)
      showToast({ tone: 'success', message: t('Chat settings saved') })
    } catch (error) {
      setErrorMessage(error.message)
    } finally {
      setIsSaving(false)
    }
  }

  const textField = (name, label, maximumLength, hint) => (
    <TextInput
      label={label}
      value={draft[name] ?? ''}
      maxLength={maximumLength}
      hint={hint}
      onChange={(event) => change({ [name]: event.target.value })}
    />
  )
  const switchRow = (name, label, hint) => (
    <div className={styles.switchRow}>
      <div>
        <p className={styles.switchLabel}>{label}</p>
        <p className={styles.hint}>{hint}</p>
      </div>
      <Switch label={label} isChecked={Boolean(draft[name])} onChange={(isOn) => change({ [name]: isOn })} />
    </div>
  )

  return (
    <Card title={t('Look and availability')} subtitle={subtitle}>
      <form className={styles.form} onSubmit={submit} noValidate>
        <Preview settings={draft} />

        <div className={styles.colorRow}>
          <TextInput
            label={t('Brand colour')}
            placeholder="#5b5bf6"
            value={draft.brandColor ?? ''}
            maxLength={7}
            onChange={(event) => change({ brandColor: event.target.value })}
            errorMessage={isColorInvalid ? t('Use a colour like #5b5bf6, or leave it empty for the Zenvyro colour.') : ''}
          />
          <input
            type="color"
            className={styles.colorPicker}
            aria-label={t('Pick the brand colour')}
            value={isBrandColor(draft.brandColor) ? draft.brandColor.toLowerCase() : '#5b5bf6'}
            onChange={(event) => change({ brandColor: event.target.value })}
          />
        </div>
        <div className={styles.selectField}>
          <span className={styles.fieldLabel}>{t('Position on the page')}</span>
          <Select label={t('Position on the page')} options={POSITION_OPTIONS} value={draft.position} onChange={(position) => change({ position })} />
        </div>

        {textField('launcherText', t('Words next to the chat button'), 40, t('For example "Need help?". Leave it empty to show only the button.'))}
        <TextArea
          label={t('Greeting')}
          rows={2}
          maxLength={300}
          placeholder={t('Hi! Welcome. How can we help you today?')}
          value={draft.greeting ?? ''}
          onChange={(event) => change({ greeting: event.target.value })}
        />
        {textField('replyTimeText', t('Reply time'), 80, t('For example "We usually reply within an hour". Shown only while your team is online. Leave it empty to promise nothing.'))}

        {switchRow('requireName', t('Ask for the name'), t('Visitors must give their name before they can start a chat.'))}
        {switchRow('requireEmail', t('Ask for the email'), t('Visitors must give their email before they can start a chat.'))}

        {switchRow(
          'emailReplies',
          t('Email missed replies'),
          t('When a visitor has left and someone of your team replies, the reply goes to the email they gave. AI replies are never emailed. Mention it in your privacy notice.'),
        )}
        {switchRow('showHelpCenter', t('Show the Help tab'), t('Visitors can read the knowledge base articles you marked as public.'))}

        <h4 className={styles.sectionTitle}>{t('Availability')}</h4>
        {switchRow('showOnlineStatus', t('Show the online dot'), t('Green only while your team can answer: inside the hours below, and someone used Zenvyro in the last 30 minutes.'))}
        <div className={styles.switchRow}>
          <div>
            <p className={styles.switchLabel}>{t('Only available at set hours')}</p>
            <p className={styles.hint}>{t('Outside them the chat says you are offline, and messages wait in the inbox.')}</p>
          </div>
          <Switch
            label={t('Only available at set hours')}
            isChecked={Boolean(draft.businessHours)}
            onChange={(isOn) => change({ businessHours: isOn ? WORKING_WEEK : null })}
          />
        </div>
        {draft.businessHours && (
          <>
            <label className={styles.selectField}>
              <span className={styles.fieldLabel}>{t('Time zone')}</span>
              <input
                className={styles.timeZone}
                list="widget-time-zones"
                value={draft.timezone}
                aria-label={t('Time zone')}
                onChange={(event) => change({ timezone: event.target.value })}
              />
              <datalist id="widget-time-zones">
                {listTimeZones().map((timeZone) => (
                  <option key={timeZone} value={timeZone} />
                ))}
              </datalist>
            </label>
            <ul className={styles.days}>
              {DAYS.map(({ name, label }) => {
                const day = draft.businessHours[name]
                return (
                  <li key={name} className={styles.day}>
                    <label className={styles.dayName}>
                      <input
                        type="checkbox"
                        checked={Boolean(day)}
                        onChange={(event) => changeDay(name, event.target.checked ? { open: '09:00', close: '18:00' } : null)}
                      />
                      {label}
                    </label>
                    {day ? (
                      <span className={styles.dayTimes}>
                        <input type="time" aria-label={t('{{label}} opens', { label })} value={day.open} onChange={(event) => changeDay(name, { ...day, open: event.target.value })} />
                        <span aria-hidden="true">{t('to')}</span>
                        <input type="time" aria-label={t('{{label}} closes', { label })} value={day.close} onChange={(event) => changeDay(name, { ...day, close: event.target.value })} />
                      </span>
                    ) : (
                      <span className={styles.closed}>{t('Closed')}</span>
                    )}
                  </li>
                )
              })}
            </ul>
          </>
        )}
        <TextArea
          label={t('Message while offline')}
          rows={2}
          maxLength={500}
          placeholder={t('We are away. Leave a message and we will write back.')}
          value={draft.offlineMessage ?? ''}
          onChange={(event) => change({ offlineMessage: event.target.value })}
        />

        {errorMessage && (
          <p className={styles.error} role="alert">
            {errorMessage}
          </p>
        )}
        <div>
          <Button type="submit" isLoading={isSaving} disabled={isUnchanged || isColorInvalid}>
            {t('Save chat settings')}
          </Button>
        </div>
      </form>
    </Card>
  )
}

