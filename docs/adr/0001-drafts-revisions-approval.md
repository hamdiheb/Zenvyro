# 0001. A staff reply is a draft with revisions, and only an approved revision is sent

**Status:** accepted, built (migration 010, #42).

## Context

The product promises that a reply is checked against the business's rules before the customer sees it. If the browser decides that, a second client or a bug can skip it.

## Decision

- In human mode a reply is a `message_drafts` row with one or more `message_draft_revisions`. An edit is a new revision. A reviewed revision never changes (a database trigger).
- The send request names a revision, never a text. The server sends the text it stored and reviewed.
- One revision gives at most one message (`messages.source_draft_revision_id` is unique).
- The rules are checked in the transaction that inserts the message, under the conversation's lock.
- Sending without a review is possible only when the review failed and the business allows it. It leaves its own event.

## Consequences

- For every reply we can show what the person wrote, what the review said and what was sent.
- Sending takes two requests and a job. The review adds a few seconds.
- Every new way to send a staff reply must go through a draft. `messages.original_body` was the older idea and is gone (migration 057).
