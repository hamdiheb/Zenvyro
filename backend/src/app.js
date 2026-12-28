import express from 'express'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'
import { environmentConfig } from './config/environmentConfig.js'
import { createAuthenticationRoutes } from './routes/authenticationRoutes.js'
import { createConversationsRoutes } from './routes/conversationsRoutes.js'
import { createActionRequestsRoutes } from './routes/actionRequestsRoutes.js'
import { createActionRequestsController } from './controllers/actionRequestsController.js'
import { createMessageDraftsRoutes } from './routes/messageDraftsRoutes.js'
import { createMessageDraftsController } from './controllers/messageDraftsController.js'
import { createWidgetRoutes } from './routes/widgetRoutes.js'
import { labelsRoutes } from './routes/labelsRoutes.js'
import { publicApiRoutes } from './routes/publicApiRoutes.js'
import { onboardingRoutes } from './routes/onboardingRoutes.js'
import { teamsRoutes } from './routes/teamsRoutes.js'
import { cannedResponsesRoutes } from './routes/cannedResponsesRoutes.js'
import { createUsersRoutes } from './routes/usersRoutes.js'
import { auditLogRoutes } from './routes/auditLogRoutes.js'
import { analyticsRoutes } from './routes/analyticsRoutes.js'
import { createAccountRoutes } from './routes/accountRoutes.js'
import { businessRoutes } from './routes/businessRoutes.js'
import { createCustomersRoutes, dataRequestsRoutes } from './routes/dataRequestsRoutes.js'
import { businessRulesRoutes } from './routes/businessRulesRoutes.js'
import { knowledgeArticlesRoutes } from './routes/knowledgeArticlesRoutes.js'
import { businessSettingsRoutes } from './routes/businessSettingsRoutes.js'
import { businessConfigVersionsRoutes } from './routes/businessConfigVersionsRoutes.js'
import { errorHandlerMiddleware } from './middleware/errorHandlerMiddleware.js'
import { requireTrustedOriginMiddleware } from './middleware/requireTrustedOriginMiddleware.js'
import { requestIdMiddleware, REQUEST_ID_HEADER_NAME } from './middleware/requestIdMiddleware.js'
import { NotFoundError } from './shared/errors.js'
import { createHealthRoutes } from './routes/healthRoutes.js'
import { createWebTelemetryRoutes } from './routes/webTelemetryRoutes.js'
import { pool } from './db/databasePool.js'

const TWO_YEARS_IN_SECONDS = 2 * 365 * 24 * 60 * 60

// Security headers (#156). The API only answers JSON, so nothing may be loaded from or framed around a response.
// The pages get their own headers in frontend/vercel.json.
const securityHeadersMiddleware = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
  },
  xFrameOptions: { action: 'deny' },
  // This domain only: other subdomains may belong to other services.
  strictTransportSecurity: { maxAge: TWO_YEARS_IN_SECONDS, includeSubDomains: false },
})

// Builds the whole HTTP app. The server passes a Socket.IO publisher, tests pass a no-op or a recording one.
// readiness (optional): turns /health/ready to 503 when a graceful shutdown starts (src/lifecycle/gracefulShutdown.js).
// Each call returns a new, independent app.
export function createApp({ realtimePublisher, readiness }) {
  const app = express()

  // Behind a load balancer, req.ip must be the visitor's address, not the proxy's (see TRUST_PROXY_HOP_COUNT).
  app.set('trust proxy', environmentConfig.trustProxyHopCount)

  // Also removes X-Powered-By. Before everything else, so errors and health checks carry the headers too.
  app.use(securityHeadersMiddleware)

  // Early, so every response (including CORS rejections and 404s) carries the id.
  app.use(requestIdMiddleware)

  // Before CORS and body parsing: health checks come from the server itself, never from a browser.
  app.use('/health', createHealthRoutes({ pool, readiness }))

  // The widget runs on other websites, so its routes accept any origin. They use a bearer token,
  // not the cookie, so no credentials are allowed. The staff allowlist below does not apply to them.
  // Browsers hide custom response headers from scripts unless they are exposed, so the request id is listed.
  app.use('/api/widget', cors({ origin: true, exposedHeaders: [REQUEST_ID_HEADER_NAME] }))
  app.use(
    cors({
      origin: environmentConfig.corsAllowedOrigins,
      credentials: true,
      exposedHeaders: [REQUEST_ID_HEADER_NAME],
    }),
  )
  app.use(express.json())
  app.use(cookieParser())

  // Before the origin check: visitors chat from any website, with a bearer token and never the cookie.
  app.use('/api/widget', createWidgetRoutes({ realtimePublisher }))
  // Every route below uses the staff cookie, so a write must come from the staff app (#170).
  app.use('/api', requireTrustedOriginMiddleware)

  app.use('/api/authentication', createAuthenticationRoutes({ realtimePublisher }))
  const draftsController = createMessageDraftsController({ realtimePublisher })
  const actionRequestsController = createActionRequestsController({ realtimePublisher })
  app.use('/api/conversations', createConversationsRoutes({ realtimePublisher, draftsController, actionRequestsController }))
  app.use('/api/action-requests', createActionRequestsRoutes({ controller: actionRequestsController }))
  app.use('/api/drafts', createMessageDraftsRoutes({ controller: draftsController }))
  app.use('/api/labels', labelsRoutes)
  app.use('/api/teams', teamsRoutes)
  app.use('/api/onboarding', onboardingRoutes)
  app.use('/api/canned-responses', cannedResponsesRoutes)
  app.use('/api/users', createUsersRoutes({ realtimePublisher }))
  app.use('/api/account', createAccountRoutes({ realtimePublisher }))
  app.use('/api/business', businessRoutes)
  app.use('/api/audit-log', auditLogRoutes)
  app.use('/api/analytics', analyticsRoutes)
  app.use('/api/customers', createCustomersRoutes({ realtimePublisher }))
  app.use('/api/data-requests', dataRequestsRoutes)
  app.use('/api/business-rules', businessRulesRoutes)
  app.use('/api/knowledge-articles', knowledgeArticlesRoutes)
  app.use('/api/business-settings', businessSettingsRoutes)
  app.use('/api/business-config-versions', businessConfigVersionsRoutes)
  app.use('/api/v1', publicApiRoutes)
  app.use('/api/telemetry', createWebTelemetryRoutes())

  app.use((_request, _response, nextFunction) => {
    nextFunction(new NotFoundError('Route not found.'))
  })

  app.use(errorHandlerMiddleware)

  return app
}
