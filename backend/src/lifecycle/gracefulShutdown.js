import { metrics, trace } from '@opentelemetry/api'
import { logger as applicationLogger } from '../observability/logger.js'

// Graceful shutdown (#177). On SIGTERM (a deploy replacing the container) or SIGINT:
//   1. readiness turns false, so /health/ready answers 503 and nothing routes new traffic here;
//   2. the HTTP server stops accepting connections and lets in-flight requests finish (drainMilliseconds), then
//      closes whatever is left; idle keep-alive connections are closed at once;
//   3. Socket.IO clients are disconnected, so they reconnect to the new container instead of waiting on a dead one;
//   4. at the same time the job worker finishes or gives back its running jobs (jobGraceMilliseconds), so another
//      worker runs them at once instead of after the lease ends;
//   5. events for other processes are sent and that connection closed (closeRealtime, #179);
//   6. telemetry is flushed and the database pool closed, then the process exits 0.
// A hard deadline (forceExitMilliseconds, under Docker's stop_grace_period of 30 s) exits 1 if a step hangs.
// Every part is optional: the separate worker process has no HTTP server or sockets.

export const DEFAULT_SHUTDOWN_TIMINGS = Object.freeze({
  drainMilliseconds: 15_000,
  jobGraceMilliseconds: 8_000,
  forceExitMilliseconds: 25_000,
})
const TELEMETRY_FLUSH_TIMEOUT_MILLISECONDS = 3_000

// What /health/ready reads. Ready until the shutdown starts.
export function createReadiness() {
  let isReady = true
  return {
    isReady: () => isReady,
    markNotReady: () => {
      isReady = false
    },
  }
}

export function createGracefulShutdown({
  readiness,
  httpServer,
  socketServer,
  jobWorker,
  closeRealtime,
  pool,
  timings = DEFAULT_SHUTDOWN_TIMINGS,
  flushTelemetry = flushGlobalTelemetry,
  exit = (code) => process.exit(code),
  logger = applicationLogger,
}) {
  const { drainMilliseconds, jobGraceMilliseconds, forceExitMilliseconds } = { ...DEFAULT_SHUTDOWN_TIMINGS, ...timings }
  let shutdownPromise = null

  async function closeHttpServer() {
    if (!httpServer?.listening) {
      return
    }
    const closed = new Promise((resolve) => httpServer.close(() => resolve()))
    httpServer.closeIdleConnections?.()
    let drainTimer
    const drainEnded = new Promise((resolve) => {
      drainTimer = setTimeout(() => resolve('timeout'), drainMilliseconds)
    })
    if ((await Promise.race([closed, drainEnded])) === 'timeout') {
      logger.warn(`Requests still open after ${drainMilliseconds} ms; closing them.`)
      httpServer.closeAllConnections?.()
      await closed
    }
    clearTimeout(drainTimer)
  }

  async function runShutdown(signalName) {
    logger.info(`Received ${signalName}, shutting down gracefully.`)
    const forceExitTimer = setTimeout(() => {
      logger.error(`Shutdown did not finish within ${forceExitMilliseconds} ms; exiting now.`)
      exit(1)
    }, forceExitMilliseconds)
    forceExitTimer.unref?.()

    readiness?.markNotReady()
    // Sockets are upgraded connections: the HTTP server does not wait for them, so close them explicitly.
    // Only this process's sockets: other API instances keep theirs (#179).
    socketServer?.local.disconnectSockets(true)
    await Promise.allSettled([
      closeHttpServer(),
      jobWorker?.stop({ graceMilliseconds: jobGraceMilliseconds }),
    ]).then(logRejections('stopping HTTP or jobs'))
    await Promise.allSettled([closeRealtime?.()]).then(logRejections('closing live events'))
    await Promise.allSettled([flushTelemetry()]).then(logRejections('flushing telemetry'))
    await Promise.allSettled([pool?.end()]).then(logRejections('closing the database pool'))

    clearTimeout(forceExitTimer)
    logger.info('Shutdown complete.')
    exit(0)
  }

  function logRejections(stepName) {
    return (results) => {
      for (const result of results) {
        if (result.status === 'rejected') {
          logger.error(`Shutdown: ${stepName} failed:`, result.reason)
        }
      }
    }
  }

  // A second signal while stopping changes nothing: the first shutdown is already on its way.
  function shutdown(signalName) {
    shutdownPromise ??= runShutdown(signalName)
    return shutdownPromise
  }

  function listenForSignals(processObject = process) {
    processObject.on('SIGTERM', () => shutdown('SIGTERM'))
    processObject.on('SIGINT', () => shutdown('SIGINT'))
  }

  return { shutdown, listenForSignals }
}

// Sends the last spans and metrics before exit. No-op when telemetry is off (no SDK registered).
async function flushGlobalTelemetry() {
  const providers = [metrics.getMeterProvider(), trace.getTracerProvider().getDelegate?.()]
  let flushTimer
  const flushes = Promise.allSettled(providers.map((provider) => provider?.forceFlush?.()))
  const timeout = new Promise((resolve) => {
    flushTimer = setTimeout(resolve, TELEMETRY_FLUSH_TIMEOUT_MILLISECONDS)
  })
  await Promise.race([flushes, timeout])
  clearTimeout(flushTimer)
}
