import { Navigate } from 'react-router-dom'
import { WidgetErrorPage } from '../widget/WidgetErrorPage.jsx'
import { AuthenticationLayout, RootLayout, SessionLayout } from './layouts.jsx'
import { loadPage } from './pageLoading.js'
import { RouteErrorPage } from './RouteErrorPage.jsx'

const publicRoutes = [
  { path: '/', lazy: loadPage(() => import('../home/HomePage.jsx'), 'HomePage') },
  { path: '/privacy', lazy: loadPage(() => import('../legal/LegalPlaceholderPage.jsx'), 'PrivacyPage') },
  { path: '/terms', lazy: loadPage(() => import('../legal/LegalPlaceholderPage.jsx'), 'TermsPage') },
  { path: '*', lazy: loadPage(() => import('./NotFoundPage.jsx'), 'NotFoundPage') },
]

const authenticationRoutes = [
  { path: '/sign-in', lazy: loadPage(() => import('../auth/SignInPage.jsx'), 'SignInPage') },
  { path: '/sign-up', lazy: loadPage(() => import('../auth/SignUpPage.jsx'), 'SignUpPage') },
  { path: '/accept-invitation', lazy: loadPage(() => import('../auth/AcceptInvitationPage.jsx'), 'AcceptInvitationPage') },
  { path: '/forgot-password', lazy: loadPage(() => import('../auth/ForgotPasswordPage.jsx'), 'ForgotPasswordPage') },
  { path: '/reset-password', lazy: loadPage(() => import('../auth/ResetPasswordPage.jsx'), 'ResetPasswordPage') },
  { path: '/verify-email', lazy: loadPage(() => import('../auth/VerifyEmailPage.jsx'), 'VerifyEmailPage') },
  {
    path: '/confirm-email-change',
    lazy: loadPage(() => import('../auth/ConfirmEmailChangePage.jsx'), 'ConfirmEmailChangePage'),
  },
]

const staffRoutes = [
  // The inbox stays mounted while the person goes from one conversation to the next.
  {
    path: '/agent',
    lazy: loadPage(() => import('../agent/AgentInboxPage.jsx'), 'AgentInboxPage'),
    children: [
      { index: true, element: null },
      { path: 'conversations/:conversationId', element: null },
    ],
  },
  { path: '/agent/*', element: <Navigate to="/agent" replace /> },
  { path: '/account', lazy: loadPage(() => import('../account/AccountPage.jsx'), 'AccountPage') },
  { path: '/dashboard', lazy: loadPage(() => import('../dashboard/OverviewPage.jsx'), 'OverviewPage') },
  { path: '/dashboard/rules', lazy: loadPage(() => import('../dashboard/RulesPage.jsx'), 'RulesPage') },
  { path: '/dashboard/knowledge', lazy: loadPage(() => import('../dashboard/KnowledgePage.jsx'), 'KnowledgePage') },
  {
    path: '/dashboard/canned-responses',
    lazy: loadPage(() => import('../dashboard/CannedResponsesPage.jsx'), 'CannedResponsesPage'),
  },
  { path: '/dashboard/requests', lazy: loadPage(() => import('../dashboard/RequestsPage.jsx'), 'RequestsPage') },
  { path: '/dashboard/customers', lazy: loadPage(() => import('../dashboard/CustomersPage.jsx'), 'CustomersPage') },
  { path: '/dashboard/customers/:customerId', lazy: loadPage(() => import('../dashboard/CustomerPage.jsx'), 'CustomerPage') },
  { path: '/dashboard/labels', lazy: loadPage(() => import('../dashboard/LabelsPage.jsx'), 'LabelsPage') },
  { path: '/dashboard/settings/ai', lazy: loadPage(() => import('../dashboard/AiSettingsPage.jsx'), 'AiSettingsPage') },
  {
    path: '/dashboard/settings/versions',
    lazy: loadPage(() => import('../dashboard/ConfigVersionsPage.jsx'), 'ConfigVersionsPage'),
  },
  { path: '/dashboard/team', lazy: loadPage(() => import('../dashboard/TeamPage.jsx'), 'TeamPage') },
  { path: '/dashboard/install', lazy: loadPage(() => import('../dashboard/InstallWidgetPage.jsx'), 'InstallWidgetPage') },
  { path: '/dashboard/integrations', lazy: loadPage(() => import('../dashboard/IntegrationsPage.jsx'), 'IntegrationsPage') },
  { path: '/dashboard/analytics', lazy: loadPage(() => import('../dashboard/AnalyticsPage.jsx'), 'AnalyticsPage') },
  { path: '/dashboard/audit-log', lazy: loadPage(() => import('../dashboard/AuditLogPage.jsx'), 'AuditLogPage') },
  { path: '/dashboard/data-privacy', lazy: loadPage(() => import('../dashboard/DataPrivacyPage.jsx'), 'DataPrivacyPage') },
]

// Each group has its own error page, so a failure never leaves a blank screen and staff keep their menu (#195).
export const routes = [
  {
    element: <RootLayout />,
    errorElement: <RouteErrorPage />,
    // While the first page's file loads: nothing, which on the widget keeps the host website visible.
    hydrateFallbackElement: <></>,
    children: [
      {
        element: <SessionLayout />,
        children: [
          { errorElement: <RouteErrorPage />, children: publicRoutes },
          { element: <AuthenticationLayout />, children: authenticationRoutes },
          {
            lazy: loadPage(() => import('./StaffLayout.jsx'), 'StaffLayout'),
            children: [
              {
                lazy: loadPage(() => import('./StaffLayout.jsx'), 'StaffRouteErrorPage', 'ErrorBoundary'),
                children: staffRoutes,
              },
            ],
          },
        ],
      },
      {
        path: '/widget',
        errorElement: <WidgetErrorPage />,
        lazy: loadPage(() => import('../widget/WidgetPage.jsx'), 'WidgetPage'),
      },
      { path: '/demo-store', lazy: loadPage(() => import('../demoStore/DemoStorePage.jsx'), 'DemoStorePage') },
    ],
  },
]
