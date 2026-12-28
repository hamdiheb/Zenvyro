import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { t, tags } from '../i18n/staffTexts.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { AuthCardSection } from '../components/sections/AuthCardSection'
import { Spinner } from '../components/ui/Spinner'
import { confirmEmailChange } from '../api/accountApi.js'
import styles from './AuthenticationForm.module.css'

const INVALID_LINK_MESSAGE =
  t('This link is not valid any more. Links work once, for 24 hours, and only the newest one works. Ask again from your account settings.')

// The link is /confirm-email-change#token=... . The token lives in the URL fragment so it is never sent to a server
// in a query string or logged by one.
function readChangeToken() {
  return new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token') || ''
}

// One request per token, even when React runs the effect twice in development: a second request would find the
// token already used and show an error.
const confirmationRequests = new Map()
function confirmOnce(token) {
  if (!confirmationRequests.has(token)) {
    confirmationRequests.set(token, confirmEmailChange({ token }))
  }
  return confirmationRequests.get(token)
}

// Change of email (#206). Opening the link sent to the new address makes it the sign-in email, signed in or not.
export function ConfirmEmailChangePage() {
  useDocumentTitle(t('Confirm your new email'))
  const { currentUser, updateCurrentUser } = useCurrentUser()
  const [changeToken] = useState(readChangeToken)
  const [outcome, setOutcome] = useState(changeToken ? 'checking' : 'invalid')
  const [errorMessage, setErrorMessage] = useState('')
  const [confirmedEmail, setConfirmedEmail] = useState('')

  useEffect(() => {
    if (!changeToken) {
      return undefined
    }
    let isCancelled = false
    confirmOnce(changeToken)
      .then((response) => {
        if (!isCancelled) {
          setConfirmedEmail(response.email)
          setOutcome('confirmed')
        }
      })
      .catch((error) => {
        if (!isCancelled) {
          // 409: someone else took the address after the link was sent. Other failures: a dead link.
          setErrorMessage(error.statusCode === 409 ? error.message : INVALID_LINK_MESSAGE)
          setOutcome('invalid')
        }
      })
    return () => {
      isCancelled = true
    }
  }, [changeToken])

  // Only the account that asked sees its email change in the sidebar; the link may be opened in another browser.
  useEffect(() => {
    if (outcome === 'confirmed' && currentUser && currentUser.email !== confirmedEmail) {
      updateCurrentUser({ email: confirmedEmail })
    }
  }, [outcome, confirmedEmail, currentUser, updateCurrentUser])

  const nextStepLink = currentUser ? <Link to="/account">{t('Go to account settings')}</Link> : <Link to="/sign-in">{t('Sign in')}</Link>

  if (outcome === 'checking') {
    return (
      <AuthCardSection title={t('Confirming your new email')}>
        <Spinner label={t('Confirming your new email')} />
      </AuthCardSection>
    )
  }

  if (outcome === 'invalid') {
    return (
      <AuthCardSection title={t('Confirm your new email')} footer={nextStepLink}>
        <p className={styles.formError} role="alert">
          {errorMessage || INVALID_LINK_MESSAGE}
        </p>
      </AuthCardSection>
    )
  }

  return (
    <AuthCardSection title={t('Email changed')} footer={nextStepLink}>
      <p className={styles.formNotice} role="status">
        {tags(t('From now on you sign in with <b>{{confirmedEmail}}</b>. We told your old address about the change.', { confirmedEmail }), { b: (words) => <strong>{words}</strong> })}
      </p>
    </AuthCardSection>
  )
}
