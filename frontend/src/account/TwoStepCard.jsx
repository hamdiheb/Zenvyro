import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { t } from '../i18n/staffTexts.js'
import {
  confirmTwoStepSetup,
  getAccount,
  renewRecoveryCodes,
  startTwoStepSetup,
  turnOffTwoStep,
} from '../api/accountApi.js'
import { useToast } from '../hooks/useToast.jsx'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { CodeBlock } from '../components/ui/CodeBlock'
import { PasswordInput } from '../components/ui/PasswordInput'
import { SkeletonRows } from '../components/ui/Skeleton'
import { TextInput } from '../components/ui/TextInput'
import styles from './AccountPage.module.css'

const PASSWORD_MAXIMUM_LENGTH = 72
const QR_CODE_SIZE = 176
const LOW_RECOVERY_CODE_COUNT = 3

// What the person is about to do. Each one asks for the current password first.
const ACTIONS = {
  setup: { label: t('Continue'), run: startTwoStepSetup },
  renew: { label: t('Create new codes'), run: renewRecoveryCodes },
  turnOff: { label: t('Turn off'), run: turnOffTwoStep },
}

function groupByFour(text) {
  return text.match(/.{1,4}/g).join(' ')
}

// Two-step sign-in (#162): after the password, a code from an authenticator app. Steps when switching it on: password,
// scan, first code, recovery codes. The secret and the codes stay in this component and are shown once.
export function TwoStepCard({ onOtherSessionsEnded }) {
  const { showToast } = useToast()
  const [status, setStatus] = useState(null)
  const [loadErrorMessage, setLoadErrorMessage] = useState('')
  const [action, setAction] = useState('')
  const [setup, setSetup] = useState(null)
  const [recoveryCodes, setRecoveryCodes] = useState(null)

  useEffect(() => {
    let isCancelled = false
    getAccount()
      .then((response) => !isCancelled && setStatus(response.twoStep ?? { isAvailable: false, isEnabled: false }))
      .catch((error) => !isCancelled && setLoadErrorMessage(error.message))
    return () => {
      isCancelled = true
    }
  }, [])

  const showNewCodes = (codes) => {
    setRecoveryCodes(codes)
    setStatus((current) => ({ ...current, isEnabled: true, recoveryCodesLeft: codes.length }))
  }

  const finishAction = (response) => {
    if (action === 'setup') {
      setSetup(response)
    } else if (action === 'renew') {
      showNewCodes(response.recoveryCodes)
    } else {
      setStatus((current) => ({ ...current, isEnabled: false, recoveryCodesLeft: 0 }))
      showToast({ tone: 'success', message: t('Two-step sign-in is off.') })
    }
    setAction('')
  }

  const finishSetup = (response) => {
    setSetup(null)
    showNewCodes(response.recoveryCodes)
    onOtherSessionsEnded()
    showToast({ tone: 'success', message: t('Two-step sign-in is on. Your other sessions were signed out.') })
  }

  let content
  if (loadErrorMessage) {
    content = <p className={styles.errorText}>{loadErrorMessage}</p>
  } else if (!status) {
    content = <SkeletonRows rowCount={1} />
  } else if (recoveryCodes) {
    content = <RecoveryCodes codes={recoveryCodes} onDone={() => setRecoveryCodes(null)} />
  } else if (setup) {
    content = <SetupForm setup={setup} onConfirmed={finishSetup} onCancel={() => setSetup(null)} />
  } else if (action) {
    content = <CurrentPasswordForm key={action} {...ACTIONS[action]} onDone={finishAction} onCancel={() => setAction('')} />
  } else if (status.isEnabled) {
    content = <EnabledState recoveryCodesLeft={status.recoveryCodesLeft} onChoose={setAction} />
  } else {
    content = (
      <div className={styles.settingRow}>
        <p className={styles.settingHint}>
          {status.isAvailable ? t('Off. You sign in with your password only.') : t('Not available on this server.')}
        </p>
        {status.isAvailable && <Button onClick={() => setAction('setup')}>{t('Turn on')}</Button>}
      </div>
    )
  }

  return (
    <Card
      title={t('Two-step sign-in')}
      subtitle={t('After your password, you type a code from an app on your phone. A stolen password is then not enough to get in.')}
    >
      {content}
    </Card>
  )
}

function EnabledState({ recoveryCodesLeft, onChoose }) {
  const isLow = recoveryCodesLeft <= LOW_RECOVERY_CODE_COUNT
  return (
    <div className={styles.settingRow}>
      <div>
        <p className={styles.settingLabel}>{t('On')}</p>
        <p className={styles.settingHint}>
          {recoveryCodesLeft === 1 ? t('1 recovery code left.') : t('{{recoveryCodesLeft}} recovery codes left.', { recoveryCodesLeft })}
          {isLow && ` ${t('Create new ones so you can still get in without your phone.')}`}
        </p>
      </div>
      <div className={styles.buttonRow}>
        <Button variant="secondary" size="small" onClick={() => onChoose('renew')}>
          {t('New recovery codes')}
        </Button>
        <Button variant="secondary" size="small" onClick={() => onChoose('turnOff')}>
          {t('Turn off')}
        </Button>
      </div>
    </div>
  )
}

function CurrentPasswordForm({ label, run, onDone, onCancel }) {
  const [password, setPassword] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setIsSubmitting(true)
    setErrorMessage('')
    try {
      onDone(await run({ password }))
    } catch (error) {
      setErrorMessage(error.message)
      setIsSubmitting(false)
    }
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <PasswordInput
        label={t('Confirm with your password')}
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        autoComplete="current-password"
        maxLength={PASSWORD_MAXIMUM_LENGTH}
        errorMessage={errorMessage}
        autoFocus
      />
      <div className={styles.actions}>
        <Button variant="secondary" onClick={onCancel} disabled={isSubmitting}>
          {t('Cancel')}
        </Button>
        <Button type="submit" isLoading={isSubmitting} disabled={!password}>
          {label}
        </Button>
      </div>
    </form>
  )
}

function SetupForm({ setup, onConfirmed, onCancel }) {
  const [code, setCode] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setIsSubmitting(true)
    setErrorMessage('')
    try {
      onConfirmed(await confirmTwoStepSetup({ code }))
    } catch (error) {
      setErrorMessage(error.message)
      setIsSubmitting(false)
    }
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <p className={styles.stepText}>
        {t('Scan this with an authenticator app, for example Google Authenticator, Microsoft Authenticator or your password manager.')}
      </p>
      <div className={styles.qrCode}>
        <QRCodeSVG value={setup.authenticatorUri} size={QR_CODE_SIZE} title={t('QR code for your authenticator app')} />
      </div>
      <p className={styles.stepText}>
        {t('Cannot scan it? Type this key in the app:')} <code className={styles.setupKey}>{groupByFour(setup.secret)}</code>
      </p>
      <TextInput
        label={t('Code from the app')}
        value={code}
        onChange={(event) => setCode(event.target.value)}
        autoComplete="one-time-code"
        inputMode="numeric"
        placeholder="123456"
        maxLength={7}
        errorMessage={errorMessage}
      />
      <div className={styles.actions}>
        <Button variant="secondary" onClick={onCancel} disabled={isSubmitting}>
          {t('Cancel')}
        </Button>
        <Button type="submit" isLoading={isSubmitting} disabled={!code.trim()}>
          {t('Turn on')}
        </Button>
      </div>
    </form>
  )
}

function RecoveryCodes({ codes, onDone }) {
  return (
    <div className={styles.form}>
      <p className={styles.stepText} role="status">
        {t('Save these recovery codes now, for example in your password manager. They are shown only once. Each one signs you in one time if you do not have your phone.')}
      </p>
      <CodeBlock label={t('Recovery codes')} code={codes.join('\n')} />
      <div className={styles.actions}>
        <Button onClick={onDone}>{t('I saved them')}</Button>
      </div>
    </div>
  )
}
