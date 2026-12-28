# 0002. Every business table has `business_id` and composite foreign keys

**Status:** accepted, built (migrations 004 and 005).

## Context

All businesses share one database. A query that forgets its business, or a row that points to another business, shows private conversations to a stranger.

## Decision

- Every table with business data has `business_id NOT NULL`. `messages` has it too, although the conversation already knows it.
- A reference between two such tables is a composite foreign key `(business_id, x_id)`, so the database refuses a link across businesses.
- Every query filters by the `business_id` of the session, never by one from the request.
- `tests/tenantIsolation.test.js` fails when a new table breaks the rule.

## Consequences

- A wrong link is impossible even when the code has a bug. A read that forgets the filter is still possible: row-level security closes that gap for requests and jobs ([0009](0009-row-level-security.md)).
- Tables need a `UNIQUE (business_id, id)` for others to point to, and every index starts with `business_id`.
- One large customer can later be moved to its own database by `business_id`.
