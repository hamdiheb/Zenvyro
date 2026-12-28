import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Mail } from 'lucide-react'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useFocusFirstInvalidField } from '../hooks/useFocusFirstInvalidField.js'
import { AuthCardSection } from '../components/sections/AuthCardSection'
import { TextInput } from '../components/ui/TextInput'
import { Button } from '../components/ui/Button'
import { requestPasswordReset } from '../api/authenticationApi.js'
import { findForgotPasswordFieldErrors, placeServerError } from './authenticationFormValidation.js'
import styles from './AuthenticationForm.module.css'

// Step 1 of password reset (#201). The answer is the same whether or not the email has an account,
// so this page never says which.
export function ForgotPasswordPage() {
  useDocumentTitle('Reset your password')
  const formReference = useRef(null)
  const [email, setEmail] = useState('')
  const [fieldErrors, setFieldErrors] = useState(/** @type {Record<string, string>} */ ({}))
  const [failedSubmitCount, setFailedSubmitCount] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [sentToEmail, setSentToEmail] = useState('')
  useFocusFirstInvalidField(formReference, failedSubmitCount)

  const showErrors = (nextErrors) => {
    setFieldErrors(nextErrors)
    setFailedSubmitCount((count) => count + 1)
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const validationErrors = findForgotPasswordFieldErrors({ email })
    if (Object.keys(validationErrors).length > 0) {
      showErrors(validationErrors)
      return
    }
    setIsSubmitting(true)
    try {
      await requestPasswordReset({ email: email.trim() })
      setSentToEmail(email.trim())
    } catch (error) {
      showErrors(placeServerError(error.message))
    } finally {
      setIsSubmitting(false)
    }
  }

  if (sentToEmail) {
    return (
      <AuthCardSection title="Check your email" footer={<Link to="/sign-in">Back to sign in</Link>}>
        <p className={styles.formNotice} role="status">
          If {sentToEmail} has a Zenvyro account, we sent it a link to choose a new password. The link works once,
          for one hour. Check your spam folder if it does not arrive in a few minutes.
        </p>
      </AuthCardSection>
    )
  }

  return (
    <AuthCardSection
      title="Reset your password"
      description="Enter the email you sign in with and we will send you a link to choose a new password."
      footer={
        <>
          Remembered it? <Link to="/sign-in">Sign in</Link>
        </>
      }
    >
      <form ref={formReference} className={styles.form} onSubmit={handleSubmit} noValidate>
        <TextInput
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          leadingIcon={<Mail size={16} />}
          value={email}
          onChange={(event) => {
            setEmail(event.target.value)
            setFieldErrors({})
          }}
          errorMessage={fieldErrors.email}
          autoFocus
        />
        {fieldErrors.form && (
          <p className={styles.formError} role="alert">
            {fieldErrors.form}
          </p>
        )}
        <Button type="submit" size="large" isFullWidth isLoading={isSubmitting}>
          Send reset link
        </Button>
      </form>
    </AuthCardSection>
  )
}
