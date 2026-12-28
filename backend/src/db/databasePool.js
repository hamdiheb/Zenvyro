import { Pool } from 'pg'
import { environmentConfig } from '../config/environmentConfig.js'
import { logger } from '../observability/logger.js'
import { currentBusinessId } from './tenantContext.js'

// The application's connection pool (#178). Every limit comes from environmentConfig.databasePool:
//   maximumConnectionCount        connections this process may open (the API and an in-process worker share them)
//   connectionTimeoutMilliseconds how long a query waits for a free connection, then fails (the API answers 503)
//   statementTimeoutMilliseconds  the server cancels a statement that runs longer
//   idleInTransactionTimeoutMilliseconds  the server ends a session left idle inside a transaction, so a stuck
//                                 request cannot hold row locks for ever
//   ssl                           false, or the TLS options for a managed database
export function buildPoolOptions(databaseUrl, poolConfig) {
  return {
    connectionString: databaseUrl,
    max: poolConfig.maximumConnectionCount,
    connectionTimeoutMillis: poolConfig.connectionTimeoutMilliseconds,
    idleTimeoutMillis: poolConfig.idleTimeoutMilliseconds,
    statement_timeout: poolConfig.statementTimeoutMilliseconds,
    idle_in_transaction_session_timeout: poolConfig.idleInTransactionTimeoutMilliseconds,
    ssl: poolConfig.ssl,
    application_name: poolConfig.applicationName,
  }
}

// Tells Postgres which business the next queries are for (#243). Asked for on every use of a connection, so one that
// served another business never keeps its setting. Only a change costs a round trip.
async function applyBusiness(client, businessId) {
  if ((client.appliedBusinessId ?? '') !== businessId) {
    await client.query("SELECT set_config('app.business_id', $1, false)", [businessId])
    client.appliedBusinessId = businessId
  }
}

// pool.query() takes its connection with connect() too, so this covers every query.
function scopeToBusiness(databasePool) {
  const connect = databasePool.connect.bind(databasePool)
  databasePool.connect = (callback) => {
    // Read now: a queued request for a connection is answered from another request's context.
    const businessId = currentBusinessId() ?? ''
    if (!callback) {
      return connect().then(async (client) => {
        try {
          await applyBusiness(client, businessId)
        } catch (error) {
          client.release(error)
          throw error
        }
        return client
      })
    }
    return connect((connectError, client, release) => {
      if (connectError) {
        return callback(connectError, client, release)
      }
      return applyBusiness(client, businessId).then(
        () => callback(undefined, client, release),
        (error) => {
          release(error)
          callback(error, undefined, () => {})
        },
      )
    })
  }
  return databasePool
}

export function createDatabasePool({ databaseUrl = environmentConfig.databaseUrl, poolConfig = environmentConfig.databasePool } = {}) {
  const databasePool = new Pool(buildPoolOptions(databaseUrl, poolConfig))
  // An idle connection that breaks (Postgres restarted, a network blip) is reported here. Without a listener
  // Node treats it as an unhandled 'error' event and the process crashes. The pool already dropped the
  // connection, and opens a new one on the next query.
  databasePool.on('error', (error) => {
    logger.warn('An idle database connection failed and was dropped:', error.message)
  })
  return scopeToBusiness(databasePool)
}

export const pool = createDatabasePool()
