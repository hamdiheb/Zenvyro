import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { Client } from 'pg'

// The one migration runner (#181): deploys, docker compose, CI and the tests all use it. It applies
// db/migrations/*.sql in filename order and records each file, with its checksum, in schema_migrations.
//
//   - A file that was already applied must not change: the run stops before it applies anything.
//   - Runs take turns: a second run waits for the first (advisory lock), then finds nothing left to do.
//   - Each file runs in a transaction with its schema_migrations row. A file whose first line is
//     "-- migrate:no-transaction" runs outside one, for CREATE INDEX CONCURRENTLY. It must hold one statement that can
//     run again (IF NOT EXISTS), because its row is written afterwards.
//
// How to write a migration: docs/migrations.md.

export const MIGRATIONS_DIRECTORY = fileURLToPath(new URL('../../db/migrations', import.meta.url))
// Any fixed number, the same for every run. Nothing else in the application uses this lock.
export const MIGRATION_LOCK_KEY = 181_000_181
const LOCK_RETRY_MILLISECONDS = 200
const NO_TRANSACTION_MARKER = /^-- migrate:no-transaction\s*$/

function readMigrationFiles(directory) {
  return readdirSync(directory)
    .filter((filename) => filename.endsWith('.sql'))
    .sort()
    .map((filename) => {
      const sql = readFileSync(`${directory}/${filename}`, 'utf8')
      return {
        filename,
        sql,
        checksum: createHash('sha256').update(sql).digest('hex'),
        usesTransaction: !NO_TRANSACTION_MARKER.test(sql.split('\n', 1)[0]),
      }
    })
}

// Asks again and again instead of waiting inside pg_advisory_lock(): a waiting query keeps a snapshot open, and
// CREATE INDEX CONCURRENTLY in the run that has the lock would wait for that snapshot, so both would hang.
async function waitForLock(client, log) {
  let isWaiting = false
  for (;;) {
    const result = await client.query('SELECT pg_try_advisory_lock($1) AS "hasLock"', [MIGRATION_LOCK_KEY])
    if (result.rows[0].hasLock) {
      return
    }
    if (!isWaiting) {
      log('another run is busy, waiting for it')
      isWaiting = true
    }
    await sleep(LOCK_RETRY_MILLISECONDS)
  }
}

async function readAppliedChecksums(client) {
  await client.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       filename text PRIMARY KEY,
       applied_at timestamptz NOT NULL DEFAULT now()
     )`,
  )
  await client.query('ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text')
  const result = await client.query('SELECT filename, checksum FROM schema_migrations')
  return new Map(result.rows.map((row) => [row.filename, row.checksum]))
}

function recordMigration(client, { filename, checksum }) {
  return client.query('INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)', [filename, checksum])
}

// Rows from before checksums existed take the checksum of the file as it is now.
async function checkAppliedFiles(client, migrationFiles, appliedChecksums) {
  const changedFilenames = migrationFiles
    .filter(({ filename, checksum }) => appliedChecksums.get(filename) && appliedChecksums.get(filename) !== checksum)
    .map(({ filename }) => filename)
  if (changedFilenames.length > 0) {
    throw new Error(
      `Already applied, but changed since: ${changedFilenames.join(', ')}. Restore the file and put the change in a new migration.`,
    )
  }
  for (const { filename, checksum } of migrationFiles) {
    if (appliedChecksums.get(filename) === null) {
      await client.query('UPDATE schema_migrations SET checksum = $2 WHERE filename = $1', [filename, checksum])
    }
  }
}

async function applyMigration(client, migrationFile) {
  if (!migrationFile.usesTransaction) {
    await client.query(migrationFile.sql)
    await recordMigration(client, migrationFile)
    return
  }
  await client.query('BEGIN')
  try {
    await client.query(migrationFile.sql)
    await recordMigration(client, migrationFile)
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  }
}

// connection: options for pg.Client; without any, pg reads PGHOST, PGUSER, PGPASSWORD and PGDATABASE.
// appRolePassword: when given, the API's role zenvyro_app may sign in with it (migration 026, #168). It is set on
// every run, so changing APP_DATABASE_PASSWORD is enough to rotate it.
// Returns the filenames applied by this run.
export async function runMigrations({ connection = {}, directory = MIGRATIONS_DIRECTORY, appRolePassword = '', log = () => {} } = {}) {
  const migrationFiles = readMigrationFiles(directory)
  if (migrationFiles.length === 0) {
    throw new Error(`No migrations found in ${directory}.`)
  }
  const client = new Client({ application_name: 'zenvyro-migrate', ...connection })
  await client.connect()
  try {
    // Released when the connection closes, also after a crash.
    await waitForLock(client, log)
    const appliedChecksums = await readAppliedChecksums(client)
    await checkAppliedFiles(client, migrationFiles, appliedChecksums)

    const pendingFiles = migrationFiles.filter(({ filename }) => !appliedChecksums.has(filename))
    for (const migrationFile of pendingFiles) {
      log(`apply  ${migrationFile.filename}`)
      try {
        await applyMigration(client, migrationFile)
      } catch (error) {
        throw new Error(`Migration ${migrationFile.filename} failed: ${error.message}`, { cause: error })
      }
    }
    if (appRolePassword) {
      await client.query(`ALTER ROLE zenvyro_app WITH LOGIN PASSWORD ${client.escapeLiteral(appRolePassword)}`)
      log('zenvyro_app can log in')
    }
    log(`migrations up to date (${pendingFiles.length} applied, ${migrationFiles.length - pendingFiles.length} already there)`)
    return pendingFiles.map(({ filename }) => filename)
  } finally {
    await client.end()
  }
}
