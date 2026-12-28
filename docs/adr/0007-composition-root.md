# 0007. One container builds the API and the worker

**Status:** accepted, built (#184).

## Context

The AI client and the rule enforcement were built when their module was imported, from global settings. The API and the worker each wired the jobs themselves, so the two could drift apart, and a test could not replace a part without changing a global.

## Decision

- `src/bootstrap/createContainer.js` puts the application together. `server.js` and `worker.js` both start from it.
- The AI client, the rule enforcement and the job handlers are factories. They get what they need as arguments and are built nowhere else.
- New code that calls a provider, or depends on the time, takes that as an argument.
- The database pool stays one shared module. Services and `runInTransaction` import it.

## Consequences

- A job runs the same way inside the API and in a separate worker.
- Tests in `tests/unit/` need no database: nothing connects before the first query.
- Services are still plain functions with the shared pool, not factories. Changing some of them would let one request read from one pool and write through another. It would have to be done for all of them at once, and today nothing needs a second pool. Their tests use a real PostgreSQL database on purpose, because the SQL is what they check.
