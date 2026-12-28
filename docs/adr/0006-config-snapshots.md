# 0006. AI configuration is an immutable, numbered snapshot

**Status:** accepted, built (migration 009, #40, #234).

## Context

When a customer complains about an AI reply, the question is which rules it followed at that moment. The rules may have changed since.

## Decision

- Each save of the AI settings or of a rule writes a new `business_config_versions` row with a full snapshot, in the same transaction. A trigger refuses changes to a saved version.
- `businesses.active_config_version_id` points to the one in use. Each AI call records the version it used.
- Restoring an old version writes a new version with the old content. History never changes.
- Knowledge articles are not in the snapshot: they are large and change often. Each AI call records the ids of the articles it read.

## Consequences

- A version can be cached for ever by its id. No cache has to be cleared on other servers.
- Adding a rule in five steps makes five versions. The table grows with every save, by a few kilobytes.
- The rules behind an old reply can be shown exactly. The text of an article at that time cannot.
