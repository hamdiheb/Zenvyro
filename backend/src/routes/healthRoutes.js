import { Router } from 'express'

const DATABASE_CHECK_TIMEOUT_MILLISECONDS = 2000

function rejectAfter(milliseconds) {
  return new Promise((_resolve, reject) => {
    setTimeout(() => reject(new Error(`timed out after ${milliseconds} ms`)), milliseconds).unref()
  })
}

// Health endpoints for the deploy pipeline, the Docker healthcheck and monitoring. They sit outside /api,
// so the Vercel proxy never exposes them; they are called on the server itself.
// - /health/live: the process is up and the event loop answers. No dependency is checked, so a database
//   outage never makes the container restart in a loop.
// - /health/ready: the API can serve traffic, which needs the database. 503 otherwise, and 503 as soon as a
//   graceful shutdown starts (readiness, #177).
export function createHealthRoutes({ pool, readiness }) {
  const router = Router()

  router.get('/live', (_request, response) => {
    response.json({ status: 'ok' })
  })

  router.get('/ready', async (_request, response) => {
    if (readiness && !readiness.isReady()) {
      response.status(503).json({ status: 'stopping' })
      return
    }
    try {
      await Promise.race([pool.query('SELECT 1'), rejectAfter(DATABASE_CHECK_TIMEOUT_MILLISECONDS)])
      response.json({ status: 'ok', checks: { database: 'ok' } })
    } catch {
      response.status(503).json({ status: 'unavailable', checks: { database: 'failing' } })
    }
  })

  return router
}
