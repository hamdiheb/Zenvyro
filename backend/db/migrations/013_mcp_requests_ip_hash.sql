-- GDPR (issue #123): IP addresses are personal data, so mcp_requests no longer stores them.
-- The MCP server now writes a keyed hash (HMAC-SHA256 of the IP with MCP_IP_HASH_SECRET) instead.
-- The same IP gives the same hash, so abuse from one caller can still be spotted, but the address cannot be
-- read back or guessed from the table without the secret. Changing the secret starts a new set of hashes.
-- Rows written before this migration held raw IPs: they are replaced by a marker, not kept.

ALTER TABLE mcp_requests RENAME COLUMN ip TO ip_hash;
UPDATE mcp_requests SET ip_hash = 'unhashed-removed';
