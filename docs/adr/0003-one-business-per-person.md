# 0003. A staff account belongs to one business

**Status:** accepted, built.

## Context

Some people work for more than one business, for example an agency. Memberships (one person, many businesses, a role in each) would touch the session, every permission check and every screen.

## Decision

- `users.business_id` and `users.role` are on the user. There is no membership table.
- An email address has one active account in the whole platform. After removal the same address can be invited elsewhere.
- Each business has exactly one owner. Ownership is transferred, not shared.

## Consequences

- The session answers "who, which business, which role" in one lookup, and there is no business switcher.
- Someone who helps two businesses needs two email addresses.
- Changing this later means a `memberships` table, a business chosen per session, and moving `role`. References to `users` by `(business_id, user_id)` would have to point to the membership.
