-- migrate:no-transaction
-- Issue #231: the customer list shows the newest customers first, page by page. This index gives exactly that order.
-- It also serves every lookup by business, so it replaces customers_business_id_idx (next migration).
CREATE INDEX CONCURRENTLY IF NOT EXISTS customers_business_newest_idx
  ON customers (business_id, created_at DESC, id DESC);
