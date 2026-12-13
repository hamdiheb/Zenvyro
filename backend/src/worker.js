import { pool } from './db/databasePool.js'
import { environmentConfig } from './config/environmentConfig.js'
import { createJobWorker } from './jobs/jobWorker.js'
import { createJobHandlers } from './jobs/jobHandlers.js'
import { noopRealtimePublisher } from './realtime/realtimePublisher.js'
import { logger } from './observability/logger.js'
import { registerDatabasePoolGauges, withEventMetrics } from './observability/metrics.js'

// The worker role: runs background jobs, with no HTTP server. Start it with `npm run worker`.
// The API can also run the same loop in its own process (JOB_WORKER_IN_PROCESS=true, see server.js).
const worker = createJobWorker({
  pool,
  connectionString: environmentConfig.databaseUrl,
  ssl: environmentConfig.databasePool.ssl,
  // No sockets in this process yet (R24): draft review results reach the agent by polling the draft.
  handlers: createJobHandlers({ realtimePublisher: withEventMetrics(noopRealtimePublisher) }),
})

registerDatabasePoolGauges(pool)
await worker.start()

// On a stop signal: finish or give back the running jobs, then close the database connections.
let isStopping = false
async function stopWorker(signalName) {
  if (isStopping) {
    return
  }
  isStopping = true
  logger.info(`Job worker received ${signalName}, stopping.`)
  await worker.stop()
  await pool.end()
  process.exit(0)
}

process.on('SIGTERM', () => stopWorker('SIGTERM'))
process.on('SIGINT', () => stopWorker('SIGINT'))
