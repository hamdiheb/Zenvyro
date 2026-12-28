import { createServer } from 'node:http'
import { createApp } from './app.js'
import { createContainer } from './bootstrap/createContainer.js'
import { createSocketGateway } from './realtime/socketGateway.js'
import { createRealtimeCluster } from './realtime/realtimeCluster.js'
import { logger } from './observability/logger.js'
import { createGracefulShutdown, createReadiness } from './lifecycle/gracefulShutdown.js'
import { registerDatabasePoolGauges, registerJobQueueGauges } from './observability/metrics.js'

const container = createContainer()
const { config, pool } = container

// Express and Socket.IO share one HTTP server. The HTTP server needs a request listener before Socket.IO
// attaches to it, so the listener forwards to the app, which is built once the gateway exists.
// The listener only runs on a request, which is after app is initialised, so the forward reference is safe.
const httpServer = createServer((request, response) => app(request, response))
// Set when a separate worker or another API instance also publishes events (#179).
const realtimeCluster = config.isRealtimeShared ? createRealtimeCluster() : null
const socketServer = createSocketGateway(httpServer, { adapter: realtimeCluster?.adapter })
const realtimePublisher = container.createRealtimePublisher(socketServer)
const readiness = createReadiness()
const app = createApp({ realtimePublisher, readiness })

// Queue depth for Grafana. Only the API registers it, so a separate worker does not report it twice.
registerJobQueueGauges(pool)
registerDatabasePoolGauges(pool)

const server = httpServer.listen(config.port, () => {
  // The version line doubles as the deploy marker on the Grafana dashboards.
  logger.info(`API started on port ${config.port}`, { version: process.env.APP_VERSION ?? 'unknown' })
})

// Phase 1 option: run the job worker inside the API process instead of a separate `npm run worker`.
let jobWorker = null
if (config.isJobWorkerInProcess) {
  jobWorker = container.createWorker({ realtimePublisher })
  await jobWorker.start()
  logger.info('Job worker running in the API process (Copilot reviews and autopilot replies).')
} else {
  // Without a worker, Copilot reviews stay "in review" and the AI never answers in AI mode.
  logger.warn('JOB_WORKER_IN_PROCESS is false: start `npm run worker`, or no background job (Copilot review, autopilot reply) will run.')
}

// SIGTERM on every deploy: drain requests, disconnect sockets, give back running jobs, close the pool (#177).
createGracefulShutdown({
  readiness,
  httpServer: server,
  socketServer,
  jobWorker,
  closeRealtime: realtimeCluster ? () => realtimeCluster.close(socketServer) : undefined,
  pool,
}).listenForSignals()

export { server }
