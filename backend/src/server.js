import { createServer } from 'node:http'
import { createApp } from './app.js'
import { environmentConfig } from './config/environmentConfig.js'
import { createSocketGateway } from './realtime/socketGateway.js'
import { createSocketRealtimePublisher } from './realtime/realtimePublisher.js'
import { pool } from './db/databasePool.js'
import { createJobWorker } from './jobs/jobWorker.js'
import { createJobHandlers } from './jobs/jobHandlers.js'
import { logger } from './observability/logger.js'
import { registerDatabasePoolGauges, registerJobQueueGauges, withEventMetrics } from './observability/metrics.js'

// Express and Socket.IO share one HTTP server. The HTTP server needs a request listener before Socket.IO
// attaches to it, so the listener forwards to the app, which is built once the gateway exists.
// The listener only runs on a request, which is after app is initialised, so the forward reference is safe.
const httpServer = createServer((request, response) => app(request, response))
const socketServer = createSocketGateway(httpServer)
// Every committed event is also counted for Grafana (conversations started, messages by sender).
const realtimePublisher = withEventMetrics(createSocketRealtimePublisher(socketServer))
const app = createApp({ realtimePublisher })

// Queue depth for Grafana. Only the API registers it, so a separate worker does not report it twice.
registerJobQueueGauges(pool)
registerDatabasePoolGauges(pool)

const server = httpServer.listen(environmentConfig.port, () => {
  // The version line doubles as the deploy marker on the Grafana dashboards.
  logger.info(`API started on port ${environmentConfig.port}`, { version: process.env.APP_VERSION ?? 'unknown' })
})

// Phase 1 option: run the job worker inside the API process instead of a separate `npm run worker`.
// No signal handling yet (#53): jobs running at shutdown are put back by the reaper once their lease ends.
if (environmentConfig.isJobWorkerInProcess) {
  const jobWorker = createJobWorker({
    pool,
    connectionString: environmentConfig.databaseUrl,
    ssl: environmentConfig.databasePool.ssl,
    handlers: createJobHandlers({ realtimePublisher }),
  })
  await jobWorker.start()
  logger.info('Job worker running in the API process (Copilot reviews and autopilot replies).')
} else {
  // Without a worker, Copilot reviews stay "in review" and the AI never answers in AI mode.
  logger.warn('JOB_WORKER_IN_PROCESS is false: start `npm run worker`, or no background job (Copilot review, autopilot reply) will run.')
}

export { server }
