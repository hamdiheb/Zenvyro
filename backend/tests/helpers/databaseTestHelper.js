import { Pool } from 'pg'
import { pool } from '../../src/db/databasePool.js'
import { runMigrations } from '../../src/db/migrationRunner.js'

const DEADLOCK_ERROR_CODE = '40P01'

// The database owner: for migrations and for the few test steps the app's own role may not do (#168).
export const ownerPool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 2 })

// Brings the test database up to date with the same runner as a deploy (#181).
export async function prepareTestDatabase() {
  await runMigrations({ connection: { connectionString: process.env.TEST_DATABASE_URL } })
}

// Empties the tables the tests write to. Cascades to users, sessions, invitations and conversations.
// jobs is listed too: platform jobs (business_id NULL) are not reached by the cascade. data_request_audit_log has
// no foreign keys on purpose (#203), so it is listed as well.
// A socket or request of the test before can still be running a query. Postgres then may stop the clean-up as the
// victim of a deadlock, so only that error is tried again.
export async function clearTestDatabase({ attemptsLeft = 3 } = {}) {
  try {
    await ownerPool.query('TRUNCATE TABLE businesses, jobs, rate_limit_counters, data_request_audit_log CASCADE')
  } catch (error) {
    if (error.code !== DEADLOCK_ERROR_CODE || attemptsLeft <= 1) {
      throw error
    }
    await clearTestDatabase({ attemptsLeft: attemptsLeft - 1 })
  }
}

export async function closeTestDatabase() {
  await Promise.all([pool.end(), ownerPool.end()])
}
