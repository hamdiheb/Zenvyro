import { Outlet } from 'react-router-dom'
import { t } from '../i18n/staffTexts.js'
import { ProtectedRoute } from '../auth/ProtectedRoute.jsx'
import { AppShell } from '../components/layout/AppShell'
import { StaffPage } from '../components/layout/StaffPage'
import { StaffNotificationsProvider } from '../hooks/useStaffNotifications.jsx'
import { ErrorMessage } from './RouteErrorPage.jsx'

// Around every staff page. It stays mounted while the person moves between them.
export function StaffLayout() {
  return (
    <ProtectedRoute>
      <StaffNotificationsProvider>
        <AppShell>
          <Outlet />
        </AppShell>
      </StaffNotificationsProvider>
    </ProtectedRoute>
  )
}

// A staff page that failed, inside the shell: the menu keeps working.
export function StaffRouteErrorPage() {
  return (
    <StaffPage title={t('Something went wrong')}>
      <ErrorMessage homePath="/dashboard" homeLabel={t('Go to the overview')} />
    </StaffPage>
  )
}
