import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import { ToastProvider } from './hooks/useToast.jsx'
import { startWebTelemetry, trackError } from './observability/webTelemetry.js'
import { routes } from './routing/routes.jsx'
import './i18n/index.js'
import './styles/globalStyles.css'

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
