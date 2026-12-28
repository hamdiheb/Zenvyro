import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { disconnectStaffSocket } from './useRealtimeSocket.js'
import {
  acceptStaffInvitation,
  fetchCurrentUser,
  signInStaffUser,
  signInWithCode,
  signOutStaffUser,
  signUpBusinessOwner,
} from '../api/authenticationApi.js'
import { endStaffSession, listenForStaffSessionExpiry, startStaffSession } from '../api/staffSession.js'

const SessionContext = createContext(null)

// Remembers that someone signed in on this browser (never who). Without it the public pages do not ask the API
// who is visiting: most visitors have no account (#195). It decides nothing about access.
const HAS_SIGNED_IN_STORAGE_KEY = 'zenvyro.hasSignedIn'
const UNAUTHENTICATED_STATUS_CODE = 401

function readHasSignedIn() {
  try {
    return localStorage.getItem(HAS_SIGNED_IN_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

function storeHasSignedIn(hasSignedIn) {
  try {
    if (hasSignedIn) {
      localStorage.setItem(HAS_SIGNED_IN_STORAGE_KEY, 'true')
    } else {
      localStorage.removeItem(HAS_SIGNED_IN_STORAGE_KEY)
    }
  } catch {
    // Blocked storage: the home page then shows Sign in until a staff page is opened.
  }
}

// Loads the signed-in staff user and their business once (GET /me) and shares them with every staff page. Pages that
// need the answer call checkSession(); the public pages get it only on a browser where someone has signed in.
// Sign-in and /me return { user, business }, and so does sign-up when email is off.
export function SessionProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null)
  const [isSessionChecked, setIsSessionChecked] = useState(false)
  const [isCheckedAtStart] = useState(readHasSignedIn)
  const hasStartedCheck = useRef(false)
  const [currentBusiness, setCurrentBusiness] = useState(null)
  // True after the session ended by itself (#161), so the sign-in page can say why the person is there.
  const [hasSessionExpired, setHasSessionExpired] = useState(false)

  // Every sign-in path ends here. The API client watches for 401s from now on (api/staffSession.js).
  const openSession = useCallback((sessionResponse) => {
    startStaffSession()
    storeHasSignedIn(true)
    setIsSessionChecked(true)
    setHasSessionExpired(false)
    setCurrentUser(sessionResponse.user)
    setCurrentBusiness(sessionResponse.business)
    return sessionResponse.user
  }, [])

  // Forgets the signed-in person in this tab only. ProtectedRoute then sends them to /sign-in.
  const clearSession = useCallback(() => {
    endStaffSession()
    disconnectStaffSocket()
    storeHasSignedIn(false)
    setCurrentUser(null)
    setCurrentBusiness(null)
  }, [])

  useEffect(
    () =>
      listenForStaffSessionExpiry(() => {
        setHasSessionExpired(true)
        clearSession()
      }),
    [clearSession],
  )

  // Asks at most once, also when several pages call it.
  const checkSession = useCallback(() => {
    if (hasStartedCheck.current) {
      return
    }
    hasStartedCheck.current = true
    fetchCurrentUser()
      .then(openSession)
      .catch((error) => {
        if (error.statusCode === UNAUTHENTICATED_STATUS_CODE) {
          storeHasSignedIn(false)
        }
      })
      .finally(() => setIsSessionChecked(true))
  }, [openSession])

  useEffect(() => {
    if (isCheckedAtStart) {
      checkSession()
    }
  }, [isCheckedAtStart, checkSession])

  // Resolves to a challenge token when the person also has to type a code (#162), otherwise to '' and they are signed in.
  const signIn = useCallback(
    async (credentials) => {
      const response = await signInStaffUser(credentials)
      if (response.needsCode) {
        return response.challengeToken
      }
      openSession(response)
      return ''
    },
    [openSession],
  )

  const finishSignIn = useCallback(async (codeFields) => openSession(await signInWithCode(codeFields)), [openSession])

  // Resolves to the user when the API signed them in, or to null when it sent an email instead (#153): then nobody is
  // signed in, and the answer is the same whether or not the address already had an account.
  const signUp = useCallback(
    async (signUpFields) => {
      const signUpResponse = await signUpBusinessOwner(signUpFields)
      return signUpResponse?.user ? openSession(signUpResponse) : null
    },
    [openSession],
  )

  const acceptInvitation = useCallback(
    async (invitationFields) => openSession(await acceptStaffInvitation(invitationFields)),
    [openSession],
  )

  // Rejects when the server could not be reached or failed. The cookie then still works, so the person stays
  // signed in on screen too and can try again (#161).
  const signOut = useCallback(async () => {
    await signOutStaffUser()
    setHasSessionExpired(false)
    clearSession()
  }, [clearSession])

  // After a rename (#199), so the sidebar and page titles show the new name without a reload.
  const setBusinessName = useCallback((name) => {
    setCurrentBusiness((business) => (business ? { ...business, name } : business))
  }, [])

  // After the verify link is used in this browser (#205), so the "confirm your email" banner goes at once.
  const setEmailVerifiedAt = useCallback((emailVerifiedAt) => {
    setCurrentUser((user) => (user ? { ...user, emailVerifiedAt } : user))
  }, [])

  // After the owner hands the workspace to an admin (#207): they are an admin from now on.
  const setCurrentUserRole = useCallback((role) => {
    setCurrentUser((user) => (user ? { ...user, role } : user))
  }, [])

  // After the person changes their own name or email on the account page (#206), so the sidebar updates at once.
  const updateCurrentUser = useCallback((changes) => {
    setCurrentUser((user) => (user ? { ...user, ...changes } : user))
  }, [])

  // After the owner schedules or cancels the workspace deletion (#203), so the notice appears or goes at once.
  const setWorkspaceDeletionDueAt = useCallback((deletionDueAt) => {
    setCurrentBusiness((business) => (business ? { ...business, deletionDueAt } : business))
  }, [])

  // True while a public page waits for the answer, so it does not flash the wrong buttons.
  const isSessionLoading = isCheckedAtStart && !isSessionChecked
  const businessName = currentBusiness?.name || ''
  // Set while the workspace waits to be deleted (#203): an ISO date, else null.
  const workspaceDeletionDueAt = currentBusiness?.deletionDueAt || null
  const sessionValue = useMemo(
    () => ({
      currentUser,
      isSessionLoading,
      isSessionChecked,
      checkSession,
      hasSessionExpired,
      businessName,
      setBusinessName,
      workspaceDeletionDueAt,
      setWorkspaceDeletionDueAt,
      setEmailVerifiedAt,
      setCurrentUserRole,
      updateCurrentUser,
      signIn,
      finishSignIn,
      signUp,
      acceptInvitation,
      signOut,
      clearSession,
    }),
    [
      currentUser,
      isSessionLoading,
      isSessionChecked,
      checkSession,
      hasSessionExpired,
      businessName,
      setBusinessName,
      workspaceDeletionDueAt,
      setWorkspaceDeletionDueAt,
      setEmailVerifiedAt,
      setCurrentUserRole,
      updateCurrentUser,
      signIn,
      finishSignIn,
      signUp,
      acceptInvitation,
      signOut,
      clearSession,
    ],
  )

  return <SessionContext.Provider value={sessionValue}>{children}</SessionContext.Provider>
}

export function useCurrentUser() {
  const sessionValue = useContext(SessionContext)
  if (!sessionValue) {
    throw new Error('useCurrentUser must be used inside SessionProvider.')
  }
  return sessionValue
}
