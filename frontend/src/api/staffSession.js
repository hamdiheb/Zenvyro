// The staff session as the API client sees it (#161). The cookie is HttpOnly, so the page only learns that the
// session ended when a request answers 401. SessionProvider (hooks/useCurrentUser.jsx) starts and ends it here and
// registers what to do when it expires.
let currentStaffSession = null
let sessionExpiredListener = null

export function startStaffSession() {
  currentStaffSession = { isExpired: false }
}

export function endStaffSession() {
  currentStaffSession = null
}

// Read when a request starts, and given back to expireStaffSession if that request answers 401. So a late answer
// from an old session cannot sign out a person who has signed in again since.
export function getStaffSession() {
  return currentStaffSession
}

// Tells the listener once per session, however many requests fail together.
export function expireStaffSession(staffSession) {
  if (staffSession.isExpired || staffSession !== currentStaffSession) {
    return
  }
  staffSession.isExpired = true
  currentStaffSession = null
  sessionExpiredListener?.()
}

// Returns a function that removes the listener.
export function listenForStaffSessionExpiry(listener) {
  sessionExpiredListener = listener
  return () => {
    if (sessionExpiredListener === listener) {
      sessionExpiredListener = null
    }
  }
}
