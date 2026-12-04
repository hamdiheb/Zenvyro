import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Lock, User } from 'lucide-react'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { AuthCardSection } from '../components/sections/AuthCardSection'
import { TextInput } from '../components/ui/TextInput'
import { Button } from '../components/ui/Button'
import { Spinner } from '../components/ui/Spinner'
import { findAcceptInvitationFieldErrors, placeServerError } from './authenticationFormValidation.js'
import styles from './AuthenticationForm.module.css'

// The invitation link is /accept-invitation#token=... The token sits in the URL fragment, which the
// browser never sends to a server, so it only reaches the API in the accept request body.
function readInvitationToken(locationHash) {
  return new URLSearchParams(locationHash.replace(/^#/, '')).get('token') || ''
}

function InvalidLinkCard() {
  return (
    <AuthCardSection
      title="This invitation link is incomplete"
      description="Open the full link you received, or ask your admin to send a new invitation."
      footer={
        <>
          Already have an account? <Link to="/sign-in">Sign in</Link>
        </>
      }
    />
  )
}

// Someone is already signed in on this browser (for example the admin testing the link).
// Accepting would replace their session, so they must sign out first.
function SignedInCard({ currentUser, onSignOut }) {
  return (
    <AuthCardSection
      title="You are already signed in"
      description={`You are signed in as ${currentUser.email}. Sign out to accept this invitation with a new account.`}
      footer={
        <>
          Or go back to the <Link to="/agent">inbox</Link>
        </>
      }
    >
      <Button size="large" isFullWidth onClick={onSignOut}>
        Sign out and continue
      </Button>
    </AuthCardSection>
  )
}

export function AcceptInvitationPage() {
  const { currentUser, isSessionLoading, acceptInvitation, signOut } = useCurrentUser()
  const location = useLocation()
  const navigate = useNavigate()
  const invitationToken = readInvitationToken(location.hash)
  const [formValues, setFormValues] = useState({ name: '', password: '' })
  const [fieldErrors, setFieldErrors] = useState({})
  const [isSubmitting, setIsSubmitting] = useState(false)

  if (!invitationToken) {
    return <InvalidLinkCard />
  }
  if (isSessionLoading) {
    return (
      <AuthCardSection title="Checking your invitation">
        <Spinner size={28} />
      </AuthCardSection>
    )
  }
  // While submitting, the session already switches to the new user; do not flash the signed-in card.
  if (currentUser && !isSubmitting) {
    return <SignedInCard currentUser={currentUser} onSignOut={signOut} />
  }

  const updateField = (fieldName) => (event) => {
    setFormValues((currentValues) => ({ ...currentValues, [fieldName]: event.target.value }))
    setFieldErrors((currentErrors) => ({ ...currentErrors, [fieldName]: '', form: '' }))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const validationErrors = findAcceptInvitationFieldErrors(formValues)
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors)
      return
    }
    setIsSubmitting(true)
    try {
      await acceptInvitation({ token: invitationToken, name: formValues.name.trim(), password: formValues.password })
      navigate('/agent', { replace: true })
    } catch (error) {
      // This form only has name and password; any other message (invalid link, email taken) goes above the button.
      const placedError = placeServerError(error.message)
      setFieldErrors(placedError.name || placedError.password ? placedError : { form: error.message })
      setIsSubmitting(false)
    }
  }

  return (
    <AuthCardSection
      title="Join your team"
      description="You have been invited to Zenvyro. Choose your name and a password to finish your account."
      footer={
        <>
          Already have an account? <Link to="/sign-in">Sign in</Link>
        </>
      }
    >
      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <TextInput
          label="Your name"
          autoComplete="name"
          placeholder="Jordan Lee"
          leadingIcon={<User size={16} />}
          value={formValues.name}
          onChange={updateField('name')}
          errorMessage={fieldErrors.name}
          autoFocus
        />
        <TextInput
          label="Password"
          type="password"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          leadingIcon={<Lock size={16} />}
          value={formValues.password}
          onChange={updateField('password')}
          errorMessage={fieldErrors.password}
        />
        {fieldErrors.form && (
          <p className={styles.formError} role="alert">
            {fieldErrors.form}
          </p>
        )}
        <Button type="submit" size="large" isFullWidth isLoading={isSubmitting}>
          Create my account
        </Button>
      </form>
    </AuthCardSection>
  )
}
