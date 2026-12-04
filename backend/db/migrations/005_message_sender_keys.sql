-- Tenant isolation: messages.sender_id has no foreign key, because it can hold a customer id or a user id.
-- Split it into two columns, each with a composite foreign key (business_id, x_id):
--   sender_customer_id  set for customer messages
--   sender_user_id      set for agent messages
-- ai and system messages have neither. Deleting a staff member clears sender_user_id and keeps the
-- message, as before. Deleting a customer removes their conversations and so their messages.

-- 1. Refuse to drop data: an ai or system message must not carry a sender id.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM messages WHERE sender_type IN ('ai', 'system') AND sender_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'messages of type ai or system have a sender_id; resolve them before migration 005';
  END IF;
END $$;

-- 2. New columns, filled from sender_id by sender type.
ALTER TABLE messages ADD COLUMN sender_customer_id uuid;
ALTER TABLE messages ADD COLUMN sender_user_id uuid;

UPDATE messages SET sender_customer_id = sender_id WHERE sender_type = 'customer';
UPDATE messages SET sender_user_id = sender_id WHERE sender_type = 'agent';

-- 3. Composite foreign keys. A row that points at a customer or user of another business is rejected
-- here, so an id that does not match its sender type fails the migration.
ALTER TABLE messages ADD CONSTRAINT messages_business_sender_customer_fkey
  FOREIGN KEY (business_id, sender_customer_id) REFERENCES customers (business_id, id)
  ON DELETE SET NULL (sender_customer_id);
ALTER TABLE messages ADD CONSTRAINT messages_business_sender_user_fkey
  FOREIGN KEY (business_id, sender_user_id) REFERENCES users (business_id, id)
  ON DELETE SET NULL (sender_user_id);

-- 4. Each sender type uses only its own column. At most one sender column is set.
ALTER TABLE messages ADD CONSTRAINT messages_sender_matches_type_check CHECK (
  num_nonnulls(sender_customer_id, sender_user_id) <= 1
  AND (sender_type <> 'customer' OR sender_user_id IS NULL)
  AND (sender_type <> 'agent' OR sender_customer_id IS NULL)
  AND (sender_type NOT IN ('ai', 'system') OR (sender_customer_id IS NULL AND sender_user_id IS NULL))
);

-- 5. The old column goes last, once nothing reads it.
ALTER TABLE messages DROP COLUMN sender_id;
