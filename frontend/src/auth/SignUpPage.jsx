import { useRef, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Building2, Mail, User } from 'lucide-react'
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

// The first account of a business: creates the workspace and its owner, then lands on the dashboard
// where the onboarding checklist shows what to set up first.
export function SignUpPage() {
  useDocumentTitle('Create your workspace')
  const { currentUser, signUp } = useCurrentUser()
  const navigate = useNavigate()
  const formReference = useRef(null)
  const [formValues, setFormValues] = useState({ businessName: '', name: '', email: '', password: '' })
  const [fieldErrors, setFieldErrors] = useState({})
  const [failedSubmitCount, setFailedSubmitCount] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)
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
      await signUp({
        businessName: formValues.businessName.trim(),
        name: formValues.name.trim(),
        email: formValues.email.trim(),
        password: formValues.password,
      })
      navigate('/dashboard', { replace: true })
    } catch (error) {
      if (error.statusCode === EMAIL_TAKEN_STATUS_CODE) {
        showErrors({
          email: (
            <>
              An account with this email already exists. <Link to="/sign-in">Sign in instead</Link>
            </>
          ),
        })
      } else {
        showErrors(placeServerError(error.message))
      }
      setIsSubmitting(false)
    }
  }

  return (
    <AuthCardSection
      title="Create your workspace"
      description="Free during early access. No credit card."
      footer={
        <>
          Already have an account? <Link to="/sign-in">Sign in</Link>
        </>
      }
    >
      <form ref={formReference} className={styles.form} onSubmit={handleSubmit} noValidate>
        <TextInput
          label="Business name"
          autoComplete="organization"
          placeholder="Acme Shoes"
          leadingIcon={<Building2 size={16} />}
          value={formValues.businessName}
          onChange={updateField('businessName')}
          errorMessage={fieldErrors.businessName}
          autoFocus
        />
        <TextInput
          label="Your name"
          autoComplete="name"
          placeholder="Jordan Lee"
          leadingIcon={<User size={16} />}
          value={formValues.name}
          onChange={updateField('name')}
          errorMessage={fieldErrors.name}
        />
        <TextInput
          label="Work email"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          leadingIcon={<Mail size={16} />}
          value={formValues.email}
          onChange={updateField('email')}
          errorMessage={fieldErrors.email}
        />
        <PasswordInput
          label="Password"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          value={formValues.password}
          onChange={updateField('password')}
          errorMessage={fieldErrors.password}
        />
        <PasswordStrengthHint password={formValues.password} />
        {fieldErrors.form && (
          <p className={styles.formError} role="alert">
            {fieldErrors.form}
          </p>
        )}
        <Button type="submit" size="large" isFullWidth isLoading={isSubmitting}>
          Create account
        </Button>
        <p className={styles.consent}>
          By creating an account you agree to the <Link to="/terms">Terms</Link> and{' '}
          <Link to="/privacy">Privacy policy</Link>.
        </p>
      </form>
    </AuthCardSection>
  )
}
