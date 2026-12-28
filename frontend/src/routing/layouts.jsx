import { useEffect } from 'react'
import { Outlet } from 'react-router-dom'
import { SessionProvider, useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { WebTelemetryPageViews } from '../observability/WebTelemetryPageViews.jsx'

export function RootLayout() {
  return (
    <>
      <WebTelemetryPageViews />
      <Outlet />
    </>
  )
}

// Public, sign-in and staff pages share one session. The widget and the demo store never load it.
export function SessionLayout() {
  return (
    <SessionProvider>
      <Outlet />
    </SessionProvider>
  )
}

// Sign-in, sign-up and the pages behind emailed links: they act differently for someone who is signed in.
export function AuthenticationLayout() {
  const { checkSession } = useCurrentUser()
  useEffect(() => checkSession(), [checkSession])
  return <Outlet />
}
