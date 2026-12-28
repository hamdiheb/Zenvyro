import { useRef, useState } from 'react'
import { KeyRound } from 'lucide-react'
import { t } from '../i18n/staffTexts.js'
import { useFocusFirstInvalidField } from '../hooks/useFocusFirstInvalidField.js'
import { TextInput } from '../components/ui/TextInput'
import { Button } from '../components/ui/Button'
import styles from './AuthenticationForm.module.css'

const CHALLENGE_ENDED_STATUS_CODE = 401
const CODE_MAXIMUM_LENGTH = 24

// The second step of signing in (#162). onSubmitCode(code) signs in or rejects. onStartAgain(message) goes back to the
// password: the person asked for it (no message), or the step took too long.
export function SignInCodeForm({ onSubmitCode, onStartAgain }) {
  const formReference = useRef(null)
  const [code, setCode] = useState('')
  const [isRecoveryCode, setIsRecoveryCode] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [failedSubmitCount, setFailedSubmitCount] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)
  useFocusFirstInvalidField(formReference, failedSubmitCount)

  const showError = (message) => {
    setErrorMessage(message)
    setFailedSubmitCount((count) => count + 1)
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (!code.trim()) {
      showError(t('Enter your code.'))
      return
    }
    setIsSubmitting(true)
    try {
      await onSubmitCode(code.trim())
    } catch (error) {
      if (error.statusCode === CHALLENGE_ENDED_STATUS_CODE) {
        onStartAgain(error.message)
        return
      }
      showError(error.message)
      setIsSubmitting(false)
    }
  }

  const switchKind = () => {
    setIsRecoveryCode((wasRecoveryCode) => !wasRecoveryCode)
    setCode('')
    setErrorMessage('')
  }

  return (
    <form ref={formReference} className={styles.form} onSubmit={handleSubmit} noValidate>
      <TextInput
        key={isRecoveryCode ? 'recovery' : 'app'}
        label={isRecoveryCode ? t('Recovery code') : t('Code from your authenticator app')}
        autoComplete={isRecoveryCode ? 'off' : 'one-time-code'}
        inputMode={isRecoveryCode ? 'text' : 'numeric'}
        placeholder={isRecoveryCode ? 'abcd-efgh-ijkl-mnop' : '123456'}
        maxLength={CODE_MAXIMUM_LENGTH}
        leadingIcon={<KeyRound size={16} />}
        value={code}
        onChange={(event) => {
          setCode(event.target.value)
          setErrorMessage('')
        }}
        errorMessage={errorMessage}
        autoFocus
      />
      <Button type="submit" size="large" isFullWidth isLoading={isSubmitting}>
        {t('Sign in')}
      </Button>
      <Button variant="secondary" isFullWidth onClick={switchKind} disabled={isSubmitting}>
        {isRecoveryCode ? t('Use the authenticator app') : t('Use a recovery code')}
      </Button>
      <Button variant="secondary" isFullWidth onClick={() => onStartAgain('')} disabled={isSubmitting}>
        {t('Back to sign in')}
      </Button>
    </form>
  )
}
