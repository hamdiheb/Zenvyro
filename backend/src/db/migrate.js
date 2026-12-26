import { runMigrations } from './migrationRunner.js'

// npm run migrate: brings a database up to date (see migrationRunner.js). It connects as the database owner, with
// MIGRATION_DATABASE_URL or with PGHOST, PGPORT, PGUSER, PGPASSWORD and PGDATABASE. It never falls back to DATABASE_URL:
// that is the API's role, which may not change the schema.
const connectionString = process.env.MIGRATION_DATABASE_URL
if (!connectionString && !process.env.PGHOST) {
  console.error('Set MIGRATION_DATABASE_URL, or PGHOST with PGUSER, PGPASSWORD and PGDATABASE.')
  process.exit(1)
}

try {
  await runMigrations({
    connection: connectionString ? { connectionString } : {},
    appRolePassword: process.env.APP_DATABASE_PASSWORD,
    log: console.log,
  })
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
