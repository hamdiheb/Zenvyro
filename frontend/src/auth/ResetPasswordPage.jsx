import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { t } from '../i18n/staffTexts.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useFocusFirstInvalidField } from '../hooks/useFocusFirstInvalidField.js'
import { AuthCardSection } from '../components/sections/AuthCardSection'
import { PasswordInput } from '../components/ui/PasswordInput'
import { PasswordStrengthHint } from '../components/ui/PasswordStrengthHint'
import { Button } from '../components/ui/Button'
import { resetPassword } from '../api/authenticationApi.js'
import { findResetPasswordFieldErrors, placeServerError } from './authenticationFormValidation.js'
import styles from './AuthenticationForm.module.css'

const INVALID_LINK_MESSAGE = t('This reset link is not valid any more. Links work once, for one hour.')
const BAD_REQUEST_STATUS_CODE = 400
const PASSWORD_CHANGED_NOTICE = t('Your password was changed and you were signed out everywhere. Sign in with your new password.')

// The reset link is /reset-password#token=... . The token lives in the URL fragment so it is never sent to a
// server in a query string or logged by one.
function readResetToken() {
  return new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token') || ''
}

function InvalidLinkCard() {
  return (
    <AuthCardSection title={t('Choose a new password')} footer={<Link to="/sign-in">{t('Back to sign in')}</Link>}>
      <p className={styles.formError} role="alert">
        {INVALID_LINK_MESSAGE}
        <Link className={styles.formErrorAction} to="/forgot-password">
          {t('Send a new link')}
        </Link>
      </p>
    </AuthCardSection>
  )
}

// Step 2 of password reset (#201). Setting the password ends every session, so afterwards the person signs in
// again with the new password.
export function ResetPasswordPage() {
  useDocumentTitle(t('Choose a new password'))
  const { signOut, clearSession } = useCurrentUser()
  const navigate = useNavigate()
  const formReference = useRef(null)
  const [resetToken] = useState(readResetToken)
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState(/** @type {Record<string, string>} */ ({}))
  const [failedSubmitCount, setFailedSubmitCount] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isLinkInvalid, setIsLinkInvalid] = useState(false)
  useFocusFirstInvalidField(formReference, failedSubmitCount)

  if (!resetToken || isLinkInvalid) {
    return <InvalidLinkCard />
  }

  const showErrors = (nextErrors) => {
    setFieldErrors(nextErrors)
    setFailedSubmitCount((count) => count + 1)
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const validationErrors = findResetPasswordFieldErrors({ password })
    if (Object.keys(validationErrors).length > 0) {
      showErrors(validationErrors)
      return
    }
    setIsSubmitting(true)
    try {
      await resetPassword({ token: resetToken, password })
      // Every session just ended, this browser's included. Forget the signed-in user if there was one.
      await signOut().catch(clearSession)
      navigate('/sign-in', { replace: true, state: { notice: PASSWORD_CHANGED_NOTICE } })
    } catch (error) {
      setIsSubmitting(false)
      if (error.statusCode === BAD_REQUEST_STATUS_CODE && /reset link/i.test(error.message)) {
        setIsLinkInvalid(true)
        return
      }
      showErrors(placeServerError(error))
    }
  }

  return (
    <AuthCardSection
      title={t('Choose a new password')}
      description={t('After saving, you will be signed out everywhere and can sign in with the new password.')}
      footer={<Link to="/sign-in">{t('Back to sign in')}</Link>}
    >
      <form ref={formReference} className={styles.form} onSubmit={handleSubmit} noValidate>
        <PasswordInput
          label={t('New password')}
          autoComplete="new-password"
          placeholder={t('At least 8 characters')}
          value={password}
          onChange={(event) => {
            setPassword(event.target.value)
            setFieldErrors({})
          }}
          errorMessage={fieldErrors.password}
          autoFocus
        />
        {!fieldErrors.password && <PasswordStrengthHint password={password} />}
        {fieldErrors.form && (
          <p className={styles.formError} role="alert">
            {fieldErrors.form}
          </p>
        )}
        <Button type="submit" size="large" isFullWidth isLoading={isSubmitting}>
          {t('Save new password')}
        </Button>
      </form>
    </AuthCardSection>
  )
}
