# Architecture decision records

One short page per decision that is hard to undo. It says what we chose, why, and what it costs. When a decision changes, write a new record and mark the old one as replaced. Do not rewrite history.

| Record | Decision |
|---|---|
| [0001](0001-drafts-revisions-approval.md) | A staff reply is a draft with revisions, and only an approved revision is sent |
| [0002](0002-tenant-keys.md) | Every business table has `business_id` and composite foreign keys |
| [0003](0003-one-business-per-person.md) | A staff account belongs to one business |
| [0004](0004-public-api-and-event-versions.md) | The public API is versioned in the path, the widget API and events only grow |
| [0005](0005-ai-data-handling.md) | What we send to an AI provider, and how long we keep it |
| [0006](0006-config-snapshots.md) | AI configuration is an immutable, numbered snapshot |
| [0007](0007-composition-root.md) | One container builds the API and the worker |
| [0008](0008-module-boundaries.md) | Lint keeps the folders apart, and topics move into modules one at a time |
| [0009](0009-row-level-security.md) | The database also keeps businesses apart, once the app says whom it works for |

A new record: copy the headings of an existing one (Status, Context, Decision, Consequences) and use the next number.
