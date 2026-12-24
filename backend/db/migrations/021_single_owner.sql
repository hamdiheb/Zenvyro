-- Issue #207: the owner can hand the workspace to an admin. A workspace has exactly one owner; until now only the
-- code kept it that way. The index makes the database refuse a second owner, so a transfer must demote the old
-- owner before it promotes the new one.
CREATE UNIQUE INDEX users_one_owner_per_business_idx ON users (business_id) WHERE role = 'owner';
