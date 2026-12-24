import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { disconnectStaffSocket } from './useRealtimeSocket.js'
import {
  acceptStaffInvitation,
  fetchCurrentUser,
  signInStaffUser,
  signOutStaffUser,
  signUpBusinessOwner,
} from '../api/authenticationApi.js'

const SessionContext = createContext(null)

// Loads the signed-in staff user and their business once (GET /me) and shares them with every staff page.
// Sign-up, sign-in and /me all return { user, business }.
export function SessionProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null)
  const [isSessionLoading, setIsSessionLoading] = useState(true)
  const [currentBusiness, setCurrentBusiness] = useState(null)

  useEffect(() => {
    let isCancelled = false
    fetchCurrentUser()
      .then((sessionResponse) => {
        if (!isCancelled) {
          setCurrentUser(sessionResponse.user)
          setCurrentBusiness(sessionResponse.business)
        }
      })
      .catch(() => {
        if (!isCancelled) {
          setCurrentUser(null)
        }
      })
      .finally(() => {
        if (!isCancelled) {
          setIsSessionLoading(false)
        }
      })
    return () => {
      isCancelled = true
    }
  }, [])

  const signIn = useCallback(async (credentials) => {
    const signInResponse = await signInStaffUser(credentials)
    setCurrentUser(signInResponse.user)
    setCurrentBusiness(signInResponse.business)
    return signInResponse.user
  }, [])

  const signUp = useCallback(async (signUpFields) => {
    const signUpResponse = await signUpBusinessOwner(signUpFields)
    setCurrentUser(signUpResponse.user)
    setCurrentBusiness(signUpResponse.business)
    return signUpResponse.user
  }, [])

  const acceptInvitation = useCallback(async (invitationFields) => {
    const invitationResponse = await acceptStaffInvitation(invitationFields)
    setCurrentUser(invitationResponse.user)
    setCurrentBusiness(invitationResponse.business)
    return invitationResponse.user
  }, [])

  const signOut = useCallback(async () => {
    try {
      await signOutStaffUser()
    } finally {
      disconnectStaffSocket()
      setCurrentUser(null)
      setCurrentBusiness(null)
    }
  }, [])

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

  const businessName = currentBusiness?.name || ''
  // Set while the workspace waits to be deleted (#203): an ISO date, else null.
  const workspaceDeletionDueAt = currentBusiness?.deletionDueAt || null
  const sessionValue = useMemo(
    () => ({
      currentUser,
      isSessionLoading,
      businessName,
      setBusinessName,
      workspaceDeletionDueAt,
      setWorkspaceDeletionDueAt,
      setEmailVerifiedAt,
      setCurrentUserRole,
      updateCurrentUser,
      signIn,
      signUp,
      acceptInvitation,
      signOut,
    }),
    [
      currentUser,
      isSessionLoading,
      businessName,
      setBusinessName,
      workspaceDeletionDueAt,
      setWorkspaceDeletionDueAt,
      setEmailVerifiedAt,
      setCurrentUserRole,
      updateCurrentUser,
      signIn,
      signUp,
      acceptInvitation,
      signOut,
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
