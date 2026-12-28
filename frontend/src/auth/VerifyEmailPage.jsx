import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { t } from '../i18n/staffTexts.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { AuthCardSection } from '../components/sections/AuthCardSection'
import { Spinner } from '../components/ui/Spinner'
import { verifyEmail } from '../api/authenticationApi.js'
import styles from './AuthenticationForm.module.css'

const INVALID_LINK_MESSAGE =
  t('This confirmation link is not valid any more. Links work once, for 24 hours. Sign in to get a new one.')

// The link is /verify-email#token=... . The token lives in the URL fragment so it is never sent to a server in a
// query string or logged by one.
function readVerificationToken() {
  return new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token') || ''
}

// One request per token, even when React runs the effect twice in development: a second request would find the
// token already used and show an error.
const verificationRequests = new Map()
function verifyOnce(token) {
  if (!verificationRequests.has(token)) {
    verificationRequests.set(token, verifyEmail({ token }))
  }
  return verificationRequests.get(token)
}

// Email verification (#205). Opening the link confirms the address, signed in or not.
export function VerifyEmailPage() {
  useDocumentTitle(t('Confirm your email'))
  const { currentUser, setEmailVerifiedAt } = useCurrentUser()
  const [verificationToken] = useState(readVerificationToken)
  const [outcome, setOutcome] = useState(verificationToken ? 'checking' : 'invalid')

  useEffect(() => {
    if (!verificationToken) {
      return undefined
    }
    let isCancelled = false
    verifyOnce(verificationToken)
      .then((response) => {
        if (!isCancelled) {
          setEmailVerifiedAt(response.emailVerifiedAt)
          setOutcome('confirmed')
        }
      })
      .catch(() => {
        if (!isCancelled) {
          setOutcome('invalid')
        }
      })
    return () => {
      isCancelled = true
    }
  }, [verificationToken, setEmailVerifiedAt])

  const nextStepLink = currentUser ? (
    <Link to="/dashboard">{t('Go to your dashboard')}</Link>
  ) : (
    <Link to="/sign-in">{t('Sign in')}</Link>
  )

  if (outcome === 'checking') {
    return (
      <AuthCardSection title={t('Confirming your email')}>
        <Spinner label={t('Confirming your email')} />
      </AuthCardSection>
    )
  }

  if (outcome === 'invalid') {
    return (
      <AuthCardSection title={t('Confirm your email')} footer={nextStepLink}>
        <p className={styles.formError} role="alert">
          {INVALID_LINK_MESSAGE}
        </p>
      </AuthCardSection>
    )
  }

  return (
    <AuthCardSection title={t('Email confirmed')} footer={nextStepLink}>
      <p className={styles.formNotice} role="status">
        {t('Thank you. Your chat widget and AI replies can now be switched on.')}
      </p>
    </AuthCardSection>
  )
}
