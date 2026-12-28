import { useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Mail } from 'lucide-react'
import { t, tags } from '../i18n/staffTexts.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useFocusFirstInvalidField } from '../hooks/useFocusFirstInvalidField.js'
import { AuthCardSection } from '../components/sections/AuthCardSection'
import { TextInput } from '../components/ui/TextInput'
import { PasswordInput } from '../components/ui/PasswordInput'
import { Button } from '../components/ui/Button'
import { SignInCodeForm } from './SignInCodeForm.jsx'
import { findSignInFieldErrors, placeServerError } from './authenticationFormValidation.js'
import styles from './AuthenticationForm.module.css'

const DEFAULT_LANDING_PATH = '/dashboard'

// "Forgot password?" leads to the password reset flow (#201). A notice passed in the location state (for example
// after a password reset) is shown above the form.
export function SignInPage() {
  useDocumentTitle(t('Sign in'))
  const { currentUser, signIn, finishSignIn } = useCurrentUser()
  const navigate = useNavigate()
  const location = useLocation()
  const formReference = useRef(null)
  const [formValues, setFormValues] = useState({ email: '', password: '' })
  const [fieldErrors, setFieldErrors] = useState(/** @type {Record<string, string>} */ ({}))
  const [failedSubmitCount, setFailedSubmitCount] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)
  // Set once the password was right and a code is needed too (#162).
  const [challengeToken, setChallengeToken] = useState('')
  useFocusFirstInvalidField(formReference, failedSubmitCount)

  const returnPath = location.state?.returnPath || DEFAULT_LANDING_PATH
  const notice = location.state?.notice || ''
  if (currentUser) {
    return <Navigate to={returnPath} replace />
  }

  const updateField = (fieldName) => (event) => {
    setFormValues((currentValues) => ({ ...currentValues, [fieldName]: event.target.value }))
    setFieldErrors((currentErrors) => ({ ...currentErrors, [fieldName]: '', form: '' }))
  }

  const showErrors = (nextErrors) => {
    setFieldErrors(nextErrors)
    setFailedSubmitCount((count) => count + 1)
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const validationErrors = findSignInFieldErrors(formValues)
    if (Object.keys(validationErrors).length > 0) {
      showErrors(validationErrors)
      return
    }
    setIsSubmitting(true)
    try {
      const nextChallengeToken = await signIn({ email: formValues.email.trim(), password: formValues.password })
      if (nextChallengeToken) {
        setChallengeToken(nextChallengeToken)
        setIsSubmitting(false)
        return
      }
      navigate(returnPath, { replace: true })
    } catch (error) {
      // A wrong email or password is one message above the button; it never says which one was wrong.
      showErrors(error.statusCode === 401 ? { form: error.message } : placeServerError(error))
      setIsSubmitting(false)
    }
  }

  if (challengeToken) {
    return (
      <AuthCardSection title={t('One more step')} description={t('Two-step sign-in is on for your account.')}>
        <SignInCodeForm
          onSubmitCode={async (code) => {
            await finishSignIn({ challengeToken, code })
            navigate(returnPath, { replace: true })
          }}
          onStartAgain={(message) => {
            setChallengeToken('')
            setFormValues((currentValues) => ({ ...currentValues, password: '' }))
            setFieldErrors(message ? { form: message } : {})
          }}
        />
      </AuthCardSection>
    )
  }

  return (
    <AuthCardSection
      title={t('Welcome back')}
      description={t('Sign in to answer your customers.')}
      footer={
        <>{tags(t('New to Zenvyro? <link>Create a workspace</link>'), { link: (words) => <Link to="/sign-up">{words}</Link> })}</>
      }
    >
      <form ref={formReference} className={styles.form} onSubmit={handleSubmit} noValidate>
        {notice && (
          <p className={styles.formNotice} role="status">
            {notice}
          </p>
        )}
        <TextInput
          label={t('Email')}
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          leadingIcon={<Mail size={16} />}
          value={formValues.email}
          onChange={updateField('email')}
          errorMessage={fieldErrors.email}
          autoFocus
        />
        <PasswordInput
          label={t('Password')}
          autoComplete="current-password"
          placeholder={t('Your password')}
          value={formValues.password}
          onChange={updateField('password')}
          errorMessage={fieldErrors.password}
        />
        <Link className={styles.fieldLink} to="/forgot-password">
          {t('Forgot password?')}
        </Link>
        {fieldErrors.form && (
          <p className={styles.formError} role="alert">
            {fieldErrors.form}
          </p>
        )}
        <Button type="submit" size="large" isFullWidth isLoading={isSubmitting}>
          {t('Sign in')}
        </Button>
      </form>
    </AuthCardSection>
  )
}
