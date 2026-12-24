import { Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { SessionProvider } from './hooks/useCurrentUser.jsx'
import { ProtectedRoute } from './auth/ProtectedRoute.jsx'
import { SignInPage } from './auth/SignInPage.jsx'
import { SignUpPage } from './auth/SignUpPage.jsx'
import { AcceptInvitationPage } from './auth/AcceptInvitationPage.jsx'
import { ForgotPasswordPage } from './auth/ForgotPasswordPage.jsx'
import { ResetPasswordPage } from './auth/ResetPasswordPage.jsx'
import { VerifyEmailPage } from './auth/VerifyEmailPage.jsx'
import { ConfirmEmailChangePage } from './auth/ConfirmEmailChangePage.jsx'
import { AccountPage } from './account/AccountPage.jsx'
import { OverviewPage } from './dashboard/OverviewPage.jsx'
import { RulesPage } from './dashboard/RulesPage.jsx'
import { KnowledgePage } from './dashboard/KnowledgePage.jsx'
import { AiSettingsPage } from './dashboard/AiSettingsPage.jsx'
import { ConfigVersionsPage } from './dashboard/ConfigVersionsPage.jsx'
import { CannedResponsesPage } from './dashboard/CannedResponsesPage.jsx'
import { TeamPage } from './dashboard/TeamPage.jsx'
import { InstallWidgetPage } from './dashboard/InstallWidgetPage.jsx'
import { DataPrivacyPage } from './dashboard/DataPrivacyPage.jsx'
import { AgentInboxPage } from './agent/AgentInboxPage.jsx'
import { WidgetPage } from './widget/WidgetPage.jsx'
import { DemoStorePage } from './demoStore/DemoStorePage.jsx'
import { HomePage } from './home/HomePage.jsx'
import { LegalPlaceholderPage } from './legal/LegalPlaceholderPage.jsx'

// Staff routes share one session. The widget and demo store never load the staff session.
function StaffSessionLayout() {
  return (
    <SessionProvider>
      <Outlet />
    </SessionProvider>
  )
}

export function App() {
  return (
    <Routes>
      <Route element={<StaffSessionLayout />}>
        {/* The home page reads the session only to swap Sign in for Open dashboard. */}
        <Route path="/" element={<HomePage />} />
        <Route path="/privacy" element={<LegalPlaceholderPage title="Privacy policy" />} />
        <Route path="/terms" element={<LegalPlaceholderPage title="Terms of use" />} />
        <Route path="/sign-in" element={<SignInPage />} />
        <Route path="/sign-up" element={<SignUpPage />} />
        <Route path="/accept-invitation" element={<AcceptInvitationPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/confirm-email-change" element={<ConfirmEmailChangePage />} />
        <Route
          path="/account"
          element={
            <ProtectedRoute>
              <AccountPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/agent"
          element={
            <ProtectedRoute>
              <AgentInboxPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/agent/conversations/:conversationId"
          element={
            <ProtectedRoute>
              <AgentInboxPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <OverviewPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/rules"
          element={
            <ProtectedRoute>
              <RulesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/knowledge"
          element={
            <ProtectedRoute>
              <KnowledgePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/canned-responses"
          element={
            <ProtectedRoute>
              <CannedResponsesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/settings/ai"
          element={
            <ProtectedRoute>
              <AiSettingsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/settings/versions"
          element={
            <ProtectedRoute>
              <ConfigVersionsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/team"
          element={
            <ProtectedRoute>
              <TeamPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/install"
          element={
            <ProtectedRoute>
              <InstallWidgetPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/data-privacy"
          element={
            <ProtectedRoute>
              <DataPrivacyPage />
            </ProtectedRoute>
          }
        />
        <Route path="/agent/*" element={<Navigate to="/agent" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
      <Route path="/widget" element={<WidgetPage />} />
      <Route path="/demo-store" element={<DemoStorePage />} />
    </Routes>
  )
}
