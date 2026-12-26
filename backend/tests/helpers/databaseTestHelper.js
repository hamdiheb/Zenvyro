import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { Pool } from 'pg'
import { pool } from '../../src/db/databasePool.js'

const DEADLOCK_ERROR_CODE = '40P01'

const currentDirectory = dirname(fileURLToPath(import.meta.url))
const migrationsDirectory = join(currentDirectory, '..', '..', 'db', 'migrations')

// The database owner: for migrations and for the few test steps the app's own role may not do (#168).
export const ownerPool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 2 })

const BASELINE_MIGRATION_FILENAME = '001_initial_schema.sql'

// Applies db/migrations/*.sql in filename order, the same way db/migrate.sh does for the dev database:
// each file runs in its own transaction and is recorded in schema_migrations, so a new migration
// reaches the test database on the next run and applied ones are skipped.
export async function prepareTestDatabase() {
  await ownerPool.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       filename text PRIMARY KEY,
       applied_at timestamptz NOT NULL DEFAULT now()
     )`,
  )

  // Test databases built by the earlier helper (from db/schema.sql) already hold the baseline schema.
  const usersTableResult = await ownerPool.query(`SELECT to_regclass('public.users') AS table_name`)
  if (usersTableResult.rows[0].table_name !== null) {
    await ownerPool.query(
      `INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING`,
      [BASELINE_MIGRATION_FILENAME],
    )
  }

  const appliedResult = await ownerPool.query('SELECT filename FROM schema_migrations')
  const appliedFilenames = new Set(appliedResult.rows.map((row) => row.filename))
  const migrationFilenames = readdirSync(migrationsDirectory)
    .filter((filename) => filename.endsWith('.sql'))
    .sort()

  for (const filename of migrationFilenames) {
    if (appliedFilenames.has(filename)) {
      continue
    }
    const client = await ownerPool.connect()
    try {
      await client.query('BEGIN')
      await client.query(readFileSync(join(migrationsDirectory, filename), 'utf8'))
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [filename])
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }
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
