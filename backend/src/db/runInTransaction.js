import { pool } from './databasePool.js'
import { logger } from '../observability/logger.js'

/**
 * Runs a callback inside a database transaction with safe error handling.
 *
 * - Begins a transaction and runs the callback.
 * - On success, commits and returns the callback's result.
 * - On error, attempts to roll back:
 *   - If ROLLBACK succeeds, rethrows the original error.
 *   - If ROLLBACK fails (e.g., connection broken), logs the rollback failure,
 *     marks the connection as suspect, and rethrows the original error.
 * - Releases the client. If the connection is suspect, passes the error so pg
 *   destroys it instead of reusing it.
 *
 * @param {(client) => Promise<T>} callback - Async function that receives the client
 * @returns {Promise<T>} - The result of the callback
 * @throws {Error} - The original error that caused the transaction to fail, or a BEGIN/COMMIT error
 */
export async function runInTransaction(callback) {
  const client = await pool.connect()
  let connectionIsBroken = false
  let originalError = null

  try {
    // Start the transaction
    try {
      await client.query('BEGIN')
    } catch (error) {
      connectionIsBroken = true
      throw error
    }

    // Run the callback
    const result = await callback(client)

    // Commit the transaction
    try {
      await client.query('COMMIT')
    } catch (error) {
      connectionIsBroken = true
      throw error
    }

    return result
  } catch (error) {
    // Remember the original error
    originalError = error

    // Try to rollback, but don't let a rollback failure hide the original error
    try {
      await client.query('ROLLBACK')
    } catch (rollbackError) {
      // Log the rollback failure but don't rethrow it
      logger.error(
        'Failed to rollback transaction:',
        rollbackError.message,
        'Original error was:',
        originalError.message
      )
      connectionIsBroken = true
    }

    // Rethrow the original error
    throw originalError
  } finally {
    // Release the client. Pass the error if the connection is suspect so pg destroys it.
    client.release(connectionIsBroken ? originalError : undefined)
  }
}
