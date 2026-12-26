# Database migrations

One runner applies `backend/db/migrations/*.sql` everywhere: deploys, docker compose, CI and the tests (`backend/src/db/migrationRunner.js`).

## Add a migration

1. Create `backend/db/migrations/NNN_what_it_does.sql` with the next number.
2. Apply it: `docker compose run --rm migrate`. Without Docker: `MIGRATION_DATABASE_URL=... npm run migrate` from `backend/`, as the database owner.
3. Run `npm run db:schema` from `backend/` and commit `db/schema.sql` too. It uses the test server (`TEST_DATABASE_URL`) and `pg_dump` 16 or later. CI fails when the file does not match.

`schema.sql` is for reading only. Never apply it.

## Rules

- **Never change an applied file.** The runner stores a SHA-256 checksum per file and stops the deploy when one differs, even in a comment. Write a new migration instead.
- **Expand first, contract later.** The old API keeps running while a migration is applied, and again after a rollback, so every migration must work with the version that is live now:
  1. Expand: add the new column or table, nullable or with a default. Deploy code that writes both and reads the new one.
  2. Contract: remove the old column in a later release, when no running version uses it.

  To rename a column, add the new one, copy the values and drop the old one later.
- **Migrations are not undone by a rollback.** To undo one, write a new migration.

## How it runs

- Files run in filename order. Each runs in a transaction together with its row in `schema_migrations`, so a failed file leaves nothing behind.
- Two runs at the same time take turns.
- `APP_DATABASE_PASSWORD`, when set, becomes the password of the API's role `zenvyro_app` on every run.

## Without a transaction

`CREATE INDEX CONCURRENTLY` builds an index without blocking writes, but cannot run in a transaction. Make this the first line of the file:

```sql
-- migrate:no-transaction
CREATE INDEX CONCURRENTLY IF NOT EXISTS messages_example_idx ON messages (example);
```

Put one statement in such a file. If it fails half way, Postgres keeps an invalid index and `IF NOT EXISTS` then skips it, so drop that index (`DROP INDEX CONCURRENTLY messages_example_idx`) before you try again.
