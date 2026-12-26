import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from 'pg'
import { MIGRATION_LOCK_KEY, MIGRATIONS_DIRECTORY, runMigrations } from '../src/db/migrationRunner.js'

// The one migration runner (#181), against its own empty database on the test server.

const DATABASE_NAME = `migration_runner_test_${process.pid}`
const databaseUrl = new URL(process.env.TEST_DATABASE_URL)
databaseUrl.pathname = `/${DATABASE_NAME}`
const connection = { connectionString: databaseUrl.href }

let adminClient
let client
let directory

const writeMigration = (filename, sql) => writeFileSync(join(directory, filename), sql)
const run = (options = {}) => runMigrations({ connection, directory, ...options })
const readRows = async (sql) => (await client.query(sql)).rows
const readFilenames = async () =>
  (await readRows('SELECT filename FROM schema_migrations ORDER BY filename')).map((row) => row.filename)

beforeAll(async () => {
  adminClient = new Client({ connectionString: process.env.TEST_DATABASE_URL })
  await adminClient.connect()
})

beforeEach(async () => {
  await adminClient.query(`DROP DATABASE IF EXISTS ${DATABASE_NAME} WITH (FORCE)`)
  await adminClient.query(`CREATE DATABASE ${DATABASE_NAME}`)
  client = new Client(connection)
  await client.connect()
  directory = mkdtempSync(join(tmpdir(), 'migrations-'))
  writeMigration('001_items.sql', 'CREATE TABLE items (id integer PRIMARY KEY);')
})

afterEach(async () => {
  await client.end()
  rmSync(directory, { recursive: true, force: true })
})

afterAll(async () => {
  await adminClient.query(`DROP DATABASE IF EXISTS ${DATABASE_NAME} WITH (FORCE)`)
  await adminClient.end()
})

it('applies new files in order, once, with their checksum', async () => {
  writeMigration('002_first_item.sql', 'INSERT INTO items VALUES (1);')
  expect(await run()).toEqual(['001_items.sql', '002_first_item.sql'])
  expect(await run()).toEqual([])
  expect(await readRows('SELECT id FROM items')).toEqual([{ id: 1 }])
  const checksums = await readRows('SELECT checksum FROM schema_migrations')
  expect(checksums.every((row) => /^[0-9a-f]{64}$/.test(row.checksum))).toBe(true)
})

it('stops before applying anything when an applied file has changed', async () => {
  await run()
  writeMigration('001_items.sql', 'CREATE TABLE items (id bigint PRIMARY KEY);')
  writeMigration('002_more.sql', 'CREATE TABLE more (id integer);')
  await expect(run()).rejects.toThrow('changed since: 001_items.sql')
  expect(await readFilenames()).toEqual(['001_items.sql'])
})

it('takes over a database that the old runner migrated, without checksums', async () => {
  await client.query('CREATE TABLE items (id integer PRIMARY KEY)')
  await client.query('CREATE TABLE schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
  await client.query(`INSERT INTO schema_migrations (filename) VALUES ('001_items.sql')`)
  expect(await run()).toEqual([])
  writeMigration('001_items.sql', '-- edited')
  await expect(run()).rejects.toThrow('changed since: 001_items.sql')
})

it('accepts a database that is ahead of these files, as after deploying an older version', async () => {
  writeMigration('002_more.sql', 'CREATE TABLE more (id integer);')
  await run()
  rmSync(join(directory, '002_more.sql'))
  expect(await run()).toEqual([])
})

it('undoes a file that fails half way, and names it', async () => {
  writeMigration('002_broken.sql', 'CREATE TABLE half (id integer); SELECT 1 / 0;')
  await expect(run()).rejects.toThrow('Migration 002_broken.sql failed: division by zero')
  expect(await readRows(`SELECT to_regclass('half') AS name`)).toEqual([{ name: null }])
  expect(await readFilenames()).toEqual(['001_items.sql'])
})

it('runs a marked file outside a transaction, so an index can be built without blocking writes', async () => {
  const sql = 'CREATE INDEX CONCURRENTLY IF NOT EXISTS items_id_idx ON items (id);'
  writeMigration('002_index.sql', sql)
  await expect(run()).rejects.toThrow('cannot run inside a transaction block')
  writeMigration('002_index.sql', `-- migrate:no-transaction\n${sql}`)
  expect(await run()).toEqual(['002_index.sql'])
})

it('makes simultaneous runs take turns', async () => {
  writeMigration('002_slow.sql', 'SELECT pg_sleep(0.3); INSERT INTO items VALUES (1);')
  const appliedPerRun = await Promise.all([run(), run(), run()])
  expect(appliedPerRun.map((filenames) => filenames.length).sort()).toEqual([0, 0, 2])
})

it('makes simultaneous runs take turns while an index is built without blocking writes', async () => {
  writeMigration('002_slow.sql', 'SELECT pg_sleep(0.3);')
  writeMigration('003_index.sql', '-- migrate:no-transaction\nCREATE INDEX CONCURRENTLY IF NOT EXISTS items_id_idx ON items (id);')
  const appliedPerRun = await Promise.all([run(), run(), run()])
  expect(appliedPerRun.map((filenames) => filenames.length).sort()).toEqual([0, 0, 3])
})

it('waits while another run holds the lock', async () => {
  await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY])
  let isDone = false
  const waitingRun = run().then(() => { isDone = true })
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(isDone).toBe(false)
  await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY])
  await waitingRun
  expect(isDone).toBe(true)
})

it('refuses an empty directory instead of reporting success', async () => {
  rmSync(join(directory, '001_items.sql'))
  await expect(run()).rejects.toThrow('No migrations found')
})

it('builds the whole schema from an empty database', async () => {
  cpSync(MIGRATIONS_DIRECTORY, directory, { recursive: true })
  rmSync(join(directory, '001_items.sql'))
  const applied = await run()
  expect(applied[0]).toBe('001_initial_schema.sql')
  expect(await run()).toEqual([])
})
