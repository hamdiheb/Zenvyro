import { pool } from './db/databasePool.js'
import { environmentConfig } from './config/environmentConfig.js'
import { createJobWorker } from './jobs/jobWorker.js'
import { createJobHandlers } from './jobs/jobHandlers.js'
import { createRealtimeCluster, createSendOnlySocketServer } from './realtime/realtimeCluster.js'
import { createSocketRealtimePublisher } from './realtime/realtimePublisher.js'
import { logger } from './observability/logger.js'
import { createGracefulShutdown } from './lifecycle/gracefulShutdown.js'
import { registerDatabasePoolGauges, withEventMetrics } from './observability/metrics.js'

// The worker role: runs background jobs, with no HTTP server. Start it with `npm run worker`.
// The API can also run the same loop in its own process (JOB_WORKER_IN_PROCESS=true, see server.js).
//
// Results reach the inbox and the widget live through Postgres (#179). The API must share events too: it does when
// JOB_WORKER_IN_PROCESS is false.
const realtimeCluster = createRealtimeCluster()
const socketServer = createSendOnlySocketServer(realtimeCluster)

const worker = createJobWorker({
  pool,
  connectionString: environmentConfig.databaseUrl,
  ssl: environmentConfig.databasePool.ssl,
  handlers: createJobHandlers({ realtimePublisher: withEventMetrics(createSocketRealtimePublisher(socketServer)) }),
})

registerDatabasePoolGauges(pool)
await worker.start()
logger.info('Job worker started in its own process.', { version: process.env.APP_VERSION ?? 'unknown' })

// On a stop signal: finish or give back the running jobs, then close the database connections (#177).
createGracefulShutdown({ jobWorker: worker, closeRealtime: () => realtimeCluster.close(socketServer), pool }).listenForSignals()
