-- Customer identity (#28). Staff-created customers were found with a read-then-insert, so two
-- concurrent requests for the same customer could both insert. This migration:
--   1. merges existing duplicates on (business_id, external_id) into the oldest row,
--   2. makes (business_id, external_id) unique, so the insert path can use ON CONFLICT,
--   3. indexes (business_id, lower(email)) for the email lookup.
--
-- Email is indexed but NOT unique on purpose. The widget creates one customer per session with a
-- self-asserted, unverified email, so two sessions may share an email. Linking widget sessions to an
-- existing customer by email must wait for verified identity (#51). Revisit email uniqueness then.

-- 1. Merge duplicates. The oldest customer (created_at, id) in each group is kept.
CREATE TEMP TABLE customer_duplicate_map ON COMMIT DROP AS
SELECT
  id AS duplicate_customer_id,
  first_value(id) OVER (PARTITION BY business_id, external_id ORDER BY created_at, id) AS keeper_customer_id
FROM customers
WHERE external_id IS NOT NULL;

DELETE FROM customer_duplicate_map WHERE duplicate_customer_id = keeper_customer_id;

UPDATE conversations
SET customer_id = customer_duplicate_map.keeper_customer_id
FROM customer_duplicate_map
WHERE conversations.customer_id = customer_duplicate_map.duplicate_customer_id;

UPDATE widget_sessions
SET customer_id = customer_duplicate_map.keeper_customer_id
FROM customer_duplicate_map
WHERE widget_sessions.customer_id = customer_duplicate_map.duplicate_customer_id;

-- messages.sender_id has no foreign key, so customer messages must be repointed by hand.
UPDATE messages
SET sender_id = customer_duplicate_map.keeper_customer_id
FROM customer_duplicate_map
WHERE messages.sender_type = 'customer'
  AND messages.sender_id = customer_duplicate_map.duplicate_customer_id;

DELETE FROM customers
USING customer_duplicate_map
WHERE customers.id = customer_duplicate_map.duplicate_customer_id;

-- 2. One customer per external id in a business. Customers without an external id are not limited.
CREATE UNIQUE INDEX customers_business_external_id_idx
  ON customers (business_id, external_id)
  WHERE external_id IS NOT NULL;

-- 3. Fast case-insensitive email lookup within a business.
CREATE INDEX customers_business_lower_email_idx
  ON customers (business_id, lower(email))
  WHERE email IS NOT NULL;
