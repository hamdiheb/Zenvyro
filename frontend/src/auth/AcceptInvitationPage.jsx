import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { User } from 'lucide-react'
import { t, tags } from '../i18n/staffTexts.js'
import { previewStaffInvitation } from '../api/authenticationApi.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useFocusFirstInvalidField } from '../hooks/useFocusFirstInvalidField.js'
import { AuthCardSection } from '../components/sections/AuthCardSection'
import { TextInput } from '../components/ui/TextInput'
import { PasswordInput } from '../components/ui/PasswordInput'
import { PasswordStrengthHint } from '../components/ui/PasswordStrengthHint'
import { Button } from '../components/ui/Button'
import { ROLES_WITH_ARTICLE } from '../utils/staffRoles.js'
import { findAcceptInvitationFieldErrors, placeServerError } from './authenticationFormValidation.js'
import styles from './AuthenticationForm.module.css'

const INVALID_INVITATION_MESSAGE = t('This invitation link is not valid any more. Ask your admin for a new one.')
const BAD_REQUEST_STATUS_CODE = 400
const EMAIL_TAKEN_STATUS_CODE = 409

// The invitation link is /accept-invitation#token=... . The token lives in the URL fragment so it is never
// sent to a server in a query string or logged by one.
function readInvitationToken() {
  return new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token') || ''
}

// The invitation preview (#207): which workspace invites the person, as what. 'loading' | 'invalid' | the preview.
// If the preview cannot be loaded for another reason (network), the form still shows, without the workspace name.
function useInvitationPreview(invitationToken) {
  const [preview, setPreview] = useState(/** @type {any} */ (invitationToken ? 'loading' : 'invalid'))

  useEffect(() => {
    if (!invitationToken) {
      return undefined
    }
    let isCurrent = true
    previewStaffInvitation({ token: invitationToken })
      .then((previewResponse) => isCurrent && setPreview(previewResponse.invitation))
      .catch((error) => isCurrent && setPreview(error.statusCode === BAD_REQUEST_STATUS_CODE ? 'invalid' : null))
    return () => {
      isCurrent = false
    }
  }, [invitationToken])

  return preview
}

// An invited person sets their name and password. Their email and role are fixed by the invitation; the page
// shows them, with the workspace name, before they accept.
export function AcceptInvitationPage() {
  useDocumentTitle(t('Join your team'))
  const { currentUser, acceptInvitation } = useCurrentUser()
  const navigate = useNavigate()
  const formReference = useRef(null)
  const [invitationToken] = useState(readInvitationToken)
  const preview = useInvitationPreview(invitationToken)
  const [formValues, setFormValues] = useState({ name: '', password: '' })
  const [fieldErrors, setFieldErrors] = useState(/** @type {Record<string, string>} */ ({}))
  const [failedSubmitCount, setFailedSubmitCount] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)
  useFocusFirstInvalidField(formReference, failedSubmitCount)

  if (currentUser) {
    return <Navigate to="/agent" replace />
  }

  if (preview === 'invalid') {
    return (
      <AuthCardSection
        title={t('Join your team on Zenvyro')}
        footer={<Link to="/sign-in">{t('Go to sign in')}</Link>}
      >
        <p className={styles.formError} role="alert">
          {INVALID_INVITATION_MESSAGE}
        </p>
      </AuthCardSection>
    )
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
    const validationErrors = findAcceptInvitationFieldErrors(formValues)
    if (Object.keys(validationErrors).length > 0) {
      showErrors(validationErrors)
      return
    }
    setIsSubmitting(true)
    try {
      await acceptInvitation({ token: invitationToken, name: formValues.name.trim(), password: formValues.password })
      // Invited people are usually agents, so they start in the inbox.
      navigate('/agent', { replace: true })
    } catch (error) {
      // An unknown, used or expired token all get the same message, so a link cannot be probed.
      const isInvitationProblem = error.statusCode === BAD_REQUEST_STATUS_CODE && /invitation/i.test(error.message)
      if (isInvitationProblem) {
        showErrors({ form: INVALID_INVITATION_MESSAGE })
      } else if (error.statusCode === EMAIL_TAKEN_STATUS_CODE) {
        showErrors({ form: error.message })
      } else {
        showErrors(placeServerError(error))
      }
      setIsSubmitting(false)
    }
  }

  if (preview === 'loading') {
    return <AuthCardSection title={t('Join your team on Zenvyro')} description={t('Checking your invitation…')} />
  }

  const hasPreview = Boolean(preview)
  return (
    <AuthCardSection
      title={hasPreview ? t('Join {{businessName}} on Zenvyro', { businessName: preview.businessName }) : t('Join your team on Zenvyro')}
      description={
        hasPreview
          ? t('{{inviterName}} invited {{email}} to join as {{role}}. Choose your name and a password.', {
              inviterName: preview.inviterName || t('Your team'),
              email: preview.email,
              role: ROLES_WITH_ARTICLE[preview.role] || preview.role,
            })
          : t('Choose your name and a password. Your email and role come from the invitation.')
      }
      footer={
        <>{tags(t('Already have an account? <link>Sign in</link>'), { link: (words) => <Link to="/sign-in">{words}</Link> })}</>
      }
    >
      <form ref={formReference} className={styles.form} onSubmit={handleSubmit} noValidate>
        <TextInput
          label={t('Your name')}
          autoComplete="name"
          placeholder={t('Jordan Lee')}
          leadingIcon={<User size={16} />}
          value={formValues.name}
          onChange={updateField('name')}
          errorMessage={fieldErrors.name}
          autoFocus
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
          {t('Join the team')}
        </Button>
      </form>
    </AuthCardSection>
  )
}
