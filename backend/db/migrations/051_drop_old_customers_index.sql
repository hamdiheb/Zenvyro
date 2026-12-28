-- migrate:no-transaction
-- Issue #231: replaced by customers_business_newest_idx.
DROP INDEX CONCURRENTLY IF EXISTS customers_business_id_idx;
