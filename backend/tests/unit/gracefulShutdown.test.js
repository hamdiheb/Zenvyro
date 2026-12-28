import { createServer, request as httpRequest } from 'node:http'
import { EventEmitter } from 'node:events'
import express from 'express'
import { createGracefulShutdown, createReadiness } from '../../src/lifecycle/gracefulShutdown.js'
import { createHealthRoutes } from '../../src/routes/healthRoutes.js'

// Graceful shutdown (#177): readiness first, in-flight requests finish, jobs are given back, then exit.

const SILENT_LOGGER = { info() {}, warn() {}, error() {}, log() {} }
const healthyPool = { query: async () => ({ rows: [] }) }

function startServer(app) {
  const httpServer = createServer(app)
  return new Promise((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve(httpServer)))
}

function get(httpServer, path, port = httpServer.address()?.port) {
  return new Promise((resolve, reject) => {
    const clientRequest = httpRequest({ host: '127.0.0.1', port, path, agent: false }, (response) => {
      let body = ''
      response.on('data', (chunk) => { body += chunk })
      response.on('end', () => resolve({ status: response.statusCode, body }))
    })
    clientRequest.on('error', reject)
    clientRequest.end()
  })
}

function buildParts({ jobStop = async () => {} } = {}) {
  const calls = []
  const readiness = createReadiness()
  const jobWorker = { stop: async (options) => { calls.push(['jobs.stop', options]); await jobStop() } }
  const pool = { end: async () => { calls.push(['pool.end']) } }
  const socketServer = { local: { disconnectSockets: (close) => { calls.push(['sockets.disconnect', close]) } } }
  const exitCodes = []
  return { calls, readiness, jobWorker, pool, socketServer, exitCodes, exit: (code) => exitCodes.push(code) }
}

describe('graceful shutdown', () => {
  it('turns readiness off first, lets an in-flight request finish, refuses new ones, then releases jobs and exits 0', async () => {
    const parts = buildParts()
    const app = express()
    app.use('/health', createHealthRoutes({ pool: healthyPool, readiness: parts.readiness }))
    let markSlowStarted
    const slowStarted = new Promise((resolve) => { markSlowStarted = resolve })
    app.get('/slow', (_request, response) => {
      markSlowStarted()
      setTimeout(() => response.json({ done: true }), 300)
    })
    const httpServer = await startServer(app)
    const { port } = httpServer.address()
    expect((await get(httpServer, '/health/ready')).status).toBe(200)

    const slowResponse = get(httpServer, '/slow')
    await slowStarted
    const { shutdown } = createGracefulShutdown({ ...parts, httpServer, flushTelemetry: async () => {}, logger: SILENT_LOGGER })
    const shutdownDone = shutdown('SIGTERM')

    expect(parts.readiness.isReady()).toBe(false)
    expect(await slowResponse).toMatchObject({ status: 200, body: '{"done":true}' })
    await shutdownDone
    await expect(get(httpServer, '/health/live', port)).rejects.toMatchObject({ code: 'ECONNREFUSED' })

    expect(parts.calls).toEqual([
      ['sockets.disconnect', true],
      ['jobs.stop', { graceMilliseconds: 8_000 }],
      ['pool.end'],
    ])
    expect(parts.exitCodes).toEqual([0])
  })

  it('answers /health/ready with 503 once stopping', async () => {
    const readiness = createReadiness()
    const app = express()
    app.use('/health', createHealthRoutes({ pool: healthyPool, readiness }))
    const httpServer = await startServer(app)
    try {
      readiness.markNotReady()
      expect(await get(httpServer, '/health/ready')).toMatchObject({ status: 503, body: '{"status":"stopping"}' })
      expect((await get(httpServer, '/health/live')).status).toBe(200)
    } finally {
      httpServer.close()
    }
  })

  it('closes requests still open after the drain time', async () => {
    const parts = buildParts()
    const app = express()
    app.get('/hang', () => {})
    const httpServer = await startServer(app)
    const hangingResponse = get(httpServer, '/hang').catch((error) => error)
    await new Promise((resolve) => setTimeout(resolve, 50))

    const { shutdown } = createGracefulShutdown({
      ...parts,
      httpServer,
      timings: { drainMilliseconds: 100 },
      flushTelemetry: async () => {},
      logger: SILENT_LOGGER,
    })
    await shutdown('SIGTERM')

    expect(await hangingResponse).toMatchObject({ code: 'ECONNRESET' })
    expect(parts.exitCodes).toEqual([0])
  })

  it('exits 1 when a step hangs past the hard deadline', async () => {
    const parts = buildParts({ jobStop: () => new Promise(() => {}) })
    const { shutdown } = createGracefulShutdown({
      ...parts,
      timings: { forceExitMilliseconds: 100 },
      flushTelemetry: async () => {},
      logger: SILENT_LOGGER,
    })
    shutdown('SIGTERM')

    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(parts.exitCodes).toEqual([1])
  })

  it('runs once for repeated signals, and still exits when a step fails', async () => {
    const parts = buildParts({ jobStop: async () => { throw new Error('release failed') } })
    const fakeProcess = new EventEmitter()
    const { shutdown, listenForSignals } = createGracefulShutdown({ ...parts, flushTelemetry: async () => {}, logger: SILENT_LOGGER })
    listenForSignals(fakeProcess)

    fakeProcess.emit('SIGTERM')
    fakeProcess.emit('SIGINT')
    await shutdown('SIGTERM')

    expect(parts.calls.filter(([name]) => name === 'jobs.stop')).toHaveLength(1)
    expect(parts.calls.at(-1)).toEqual(['pool.end'])
    expect(parts.exitCodes).toEqual([0])
  })
})
