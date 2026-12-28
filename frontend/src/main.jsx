import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import { ToastProvider } from './hooks/useToast.jsx'
import { isWidgetPage } from './i18n/index.js'
import { loadStaffTexts } from './i18n/staffTexts.js'
import { startWebTelemetry, trackError } from './observability/webTelemetry.js'
import { routes } from './routing/routes.jsx'
import './styles/globalStyles.css'

function startApp() {
  // Creating the router loads the first page's file. Its texts must be there by then: see i18n/staffTexts.js.
  const router = createBrowserRouter(routes)

  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <ToastProvider>
        <RouterProvider router={router} onError={trackError} />
      </ToastProvider>
    </StrictMode>,
  )

  // After the first render: see webTelemetry.js for what is collected and what is not.
  startWebTelemetry()
}

if (isWidgetPage) {
  startApp()
} else {
  loadStaffTexts().then(startApp)
}
