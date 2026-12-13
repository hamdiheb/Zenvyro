import { Pool } from 'pg'
import { environmentConfig } from '../config/environmentConfig.js'
import { logger } from '../observability/logger.js'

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

export function createDatabasePool({ databaseUrl = environmentConfig.databaseUrl, poolConfig = environmentConfig.databasePool } = {}) {
  const databasePool = new Pool(buildPoolOptions(databaseUrl, poolConfig))
  // An idle connection that breaks (Postgres restarted, a network blip) is reported here. Without a listener
  // Node treats it as an unhandled 'error' event and the process crashes. The pool already dropped the
  // connection, and opens a new one on the next query.
  databasePool.on('error', (error) => {
    logger.warn('An idle database connection failed and was dropped:', error.message)
  })
  return databasePool
}

export const pool = createDatabasePool()
