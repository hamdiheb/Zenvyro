import { Client, Pool } from 'pg'
import { Server as SocketIoServer } from 'socket.io'
import { createAdapter } from '@socket.io/postgres-adapter'
import { environmentConfig } from '../config/environmentConfig.js'
import { buildPoolOptions } from '../db/databasePool.js'
import { logger as applicationLogger } from '../observability/logger.js'

// Live events between processes (#179): with this adapter, an event published in one process reaches the sockets of
// every API process, through Postgres LISTEN/NOTIFY. Used when the job worker runs on its own, or with several APIs.
//
// It has its own two connections, outside the application's pool:
//   listening   one plain connection that stays open to LISTEN. The adapter asks for a new one when it breaks. It is
//               not from a pool: the adapter never gives a broken connection back, so a pool would run out.
//   sending     a pool of one, so events arrive in the order they were published: a visitor joins a new
//               conversation before its first message is sent.
export function createRealtimeCluster({
  databaseUrl = environmentConfig.databaseUrl,
  poolConfig = environmentConfig.databasePool,
  logger = applicationLogger,
} = {}) {
  const connectionOptions = buildPoolOptions(databaseUrl, {
    ...poolConfig,
    maximumConnectionCount: 1,
    applicationName: 'zenvyro-realtime',
  })
  const reportError = (error) => logger.warn('Live events between processes failed:', error.message)

  const sendingPool = new Pool(connectionOptions)
  sendingPool.on('error', reportError)

  let listeningClient = null
  async function openListeningConnection() {
    const client = new Client(connectionOptions)
    // Without this listener a Postgres restart would crash the process.
    client.on('error', reportError)
    client.release = () => client.end()
    listeningClient = client
    await client.connect()
    return client
  }

  const adapter = createAdapter(
    { connect: openListeningConnection, query: (...parameters) => sendingPool.query(...parameters) },
    { errorHandler: reportError },
  )

  // Sends what is still waiting, then closes both connections.
  async function close(socketServer) {
    // Two rounds: a long event is stored first and announced in a second query.
    await sendingPool.query('SELECT 1')
    await sendingPool.query('SELECT 1')
    await socketServer.of('/').adapter.close()
    await sendingPool.query('SELECT 1')
    await Promise.allSettled([sendingPool.end(), listeningClient?.end()])
  }

  return { adapter, close }
}

// For a process without an HTTP server: it has no sockets of its own and only sends to the API's.
export function createSendOnlySocketServer(cluster) {
  return new SocketIoServer({ adapter: cluster.adapter })
}
