import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { ToastProvider } from './hooks/useToast.jsx'
import { App } from './App.jsx'
import { WebTelemetryPageViews } from './observability/WebTelemetryPageViews.jsx'
import { startWebTelemetry } from './observability/webTelemetry.js'
import './styles/globalStyles.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <WebTelemetryPageViews />
      <ToastProvider>
        <App />
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
)

// After the first render: see webTelemetry.js for what is collected and what is not.
startWebTelemetry()
