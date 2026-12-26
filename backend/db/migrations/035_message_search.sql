-- Issue #223: search in the inbox. The 'simple' configuration keeps every word as it is, because customers write in
-- several languages. business_id is part of the index (btree_gin), so a search reads one business's messages only.
-- The expression must stay the same as in conversationsRepository.js, or the index is not used.
CREATE EXTENSION IF NOT EXISTS btree_gin;
CREATE INDEX messages_search_idx ON messages USING gin (business_id, to_tsvector('simple', body));
