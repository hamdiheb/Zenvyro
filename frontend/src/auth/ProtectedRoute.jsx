import { useEffect } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { t } from '../i18n/staffTexts.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { Spinner } from '../components/ui/Spinner'

const SESSION_EXPIRED_NOTICE = t('Your session has ended. Please sign in again.')
const loadingScreenStyle = { display: 'grid', placeItems: 'center', height: '100vh' }

// Sends signed-out visitors to /sign-in and remembers where they were going. When the session ended by itself
// (#161) the sign-in page says so.
export function ProtectedRoute({ children }) {
  const { currentUser, isSessionChecked, checkSession, hasSessionExpired } = useCurrentUser()
  const location = useLocation()
  useEffect(() => checkSession(), [checkSession])

  if (!isSessionChecked) {
    return (
      <div style={loadingScreenStyle}>
        <Spinner size={28} label={t('Checking your session')} />
      </div>
    )
  }
  if (!currentUser) {
    return (
      <Navigate
        to="/sign-in"
        replace
        state={{
          returnPath: `${location.pathname}${location.search}`,
          notice: hasSessionExpired ? SESSION_EXPIRED_NOTICE : '',
        }}
      />
    )
  }
  return children
}
