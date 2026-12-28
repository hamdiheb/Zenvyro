import { useRef, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Building2, Mail, User } from 'lucide-react'
import { t, tags } from '../i18n/staffTexts.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useFocusFirstInvalidField } from '../hooks/useFocusFirstInvalidField.js'
import { AuthCardSection } from '../components/sections/AuthCardSection'
import { TextInput } from '../components/ui/TextInput'
import { PasswordInput } from '../components/ui/PasswordInput'
import { PasswordStrengthHint } from '../components/ui/PasswordStrengthHint'
import { Button } from '../components/ui/Button'
import { findSignUpFieldErrors, placeServerError } from './authenticationFormValidation.js'
import styles from './AuthenticationForm.module.css'

const EMAIL_TAKEN_STATUS_CODE = 409

// The first account of a business: creates the workspace and its owner. The person then confirms their email and signs in;
// the dashboard's onboarding checklist shows what to set up first. The page never says whether an email already has an
// account (#153): that is only in the email. Without email (development) the API signs in at once, or answers 409.
export function SignUpPage() {
  useDocumentTitle(t('Create your workspace'))
  const { currentUser, signUp } = useCurrentUser()
  const navigate = useNavigate()
  const formReference = useRef(null)
  const [formValues, setFormValues] = useState({ businessName: '', name: '', email: '', password: '' })
  const [fieldErrors, setFieldErrors] = useState(/** @type {Record<string, string>} */ ({}))
  const [failedSubmitCount, setFailedSubmitCount] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [sentToEmail, setSentToEmail] = useState('')
  useFocusFirstInvalidField(formReference, failedSubmitCount)

  if (currentUser) {
    return <Navigate to="/dashboard" replace />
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
    const validationErrors = findSignUpFieldErrors(formValues)
    if (Object.keys(validationErrors).length > 0) {
      showErrors(validationErrors)
      return
    }
    setIsSubmitting(true)
    try {
      const signedInUser = await signUp({
        businessName: formValues.businessName.trim(),
        name: formValues.name.trim(),
        email: formValues.email.trim(),
        password: formValues.password,
      })
      if (signedInUser) {
        navigate('/dashboard', { replace: true })
      } else {
        setSentToEmail(formValues.email.trim())
      }
    } catch (error) {
      if (error.statusCode === EMAIL_TAKEN_STATUS_CODE) {
        showErrors({
          email: (
            <>{tags(t('An account with this email already exists. <link>Sign in instead</link>'), { link: (words) => <Link to="/sign-in">{words}</Link> })}</>
          ),
        })
      } else {
        showErrors(placeServerError(error))
      }
      setIsSubmitting(false)
    }
  }

  if (sentToEmail) {
    return (
      <AuthCardSection title={t('Check your email')} footer={<Link to="/sign-in">{t('Go to sign in')}</Link>}>
        <p className={styles.formNotice} role="status">
          {t('We sent an email to {{sentToEmail}}. Open the link in it to confirm your address, then sign in. Check your spam folder if it does not arrive in a few minutes.', { sentToEmail })}
        </p>
      </AuthCardSection>
    )
  }

  return (
    <AuthCardSection
      title={t('Create your workspace')}
      description={t('Free during early access. No credit card.')}
      footer={
        <>{tags(t('Already have an account? <link>Sign in</link>'), { link: (words) => <Link to="/sign-in">{words}</Link> })}</>
      }
    >
      <form ref={formReference} className={styles.form} onSubmit={handleSubmit} noValidate>
        <TextInput
          label={t('Business name')}
          autoComplete="organization"
          placeholder={t('Acme Shoes')}
          leadingIcon={<Building2 size={16} />}
          value={formValues.businessName}
          onChange={updateField('businessName')}
          errorMessage={fieldErrors.businessName}
          autoFocus
        />
        <TextInput
          label={t('Your name')}
          autoComplete="name"
          placeholder={t('Jordan Lee')}
          leadingIcon={<User size={16} />}
          value={formValues.name}
          onChange={updateField('name')}
          errorMessage={fieldErrors.name}
        />
        <TextInput
          label={t('Work email')}
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          leadingIcon={<Mail size={16} />}
          value={formValues.email}
          onChange={updateField('email')}
          errorMessage={fieldErrors.email}
        />
        <PasswordInput
          label={t('Password')}
          autoComplete="new-password"
          placeholder={t('At least 8 characters')}
          value={formValues.password}
          onChange={updateField('password')}
          errorMessage={fieldErrors.password}
        />
        {!fieldErrors.password && <PasswordStrengthHint password={formValues.password} />}
        {fieldErrors.form && (
          <p className={styles.formError} role="alert">
            {fieldErrors.form}
          </p>
        )}
        <Button type="submit" size="large" isFullWidth isLoading={isSubmitting}>
          {t('Create account')}
        </Button>
        <p className={styles.consent}>
          {tags(t('By creating an account you agree to the <terms>Terms</terms> and <privacy>Privacy policy</privacy>.'), {
              terms: (words) => <Link to="/terms">{words}</Link>,
              privacy: (words) => <Link to="/privacy">{words}</Link>,
            })}
        </p>
      </form>
    </AuthCardSection>
  )
}
