# 0009. Row-level security behind the queries

**Status:** accepted, built (#243, migration 058).

## Context

Every query filters by `business_id` and composite foreign keys refuse links across businesses ([0002](0002-tenant-keys.md)). A read that forgets its filter would still show another business's data.

## Decision

- Every table with `business_id`, and `businesses` itself, has a policy: when `app.business_id` is set, only that business's rows can be read or written.
- The app says which business it works for once it knows: a signed-in request, a visitor's session, a widget key, an API key, a job of one business, a socket. `src/db/tenantContext.js` holds it, and the pool tells Postgres before a connection is used.
- While nothing is set, nothing is restricted. Signing in, finding a key and cleanup jobs need to look across businesses, and the version running during a deploy says nothing at all.
- The few questions about all businesses asked in between use `runAcrossBusinesses()`: the platform's AI budget, and whether an email address is already used.
- Message search runs through a function that belongs to the owner and checks the same rule, because Postgres may not use the text search index under a policy.

## Consequences

- A forgotten filter in a request or a job returns that business's rows only.
- It is a second wall, not the first. Code that runs before the business is known is not covered, so queries keep their `business_id` filter.
- A new code path that learns the business another way has to say so with `runForBusiness()`, or it stays unrestricted.
- A connection costs one extra round trip when it changes business.
- The setting lives on the connection, so a pooler between the app and Postgres must give each client its own session (not transaction pooling).
- The database owner is not restricted. Migrations and backups work as before, and the app must keep connecting as `zenvyro_app`.
