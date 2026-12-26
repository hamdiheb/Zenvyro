-- Issue #193: a number per message, counting 1, 2, 3 inside each conversation. After a dropped connection the
-- inbox and the widget ask for "everything after the last number I have" instead of missing messages.
ALTER TABLE conversations ADD COLUMN last_message_sequence integer NOT NULL DEFAULT 0;
ALTER TABLE messages ADD COLUMN sequence_number integer;

UPDATE messages SET sequence_number = numbered.sequence_number
FROM (
  SELECT id, row_number() OVER (PARTITION BY conversation_id ORDER BY created_at, id) AS sequence_number
  FROM messages
) AS numbered
WHERE messages.id = numbered.id;

UPDATE conversations SET last_message_sequence = numbered.last_message_sequence
FROM (
  SELECT conversation_id, max(sequence_number) AS last_message_sequence FROM messages GROUP BY conversation_id
) AS numbered
WHERE conversations.id = numbered.conversation_id;

-- The database numbers every message, so no writer can forget it. The update locks the conversation row, so two
-- messages never get the same number and a message is never visible before one with a lower number.
-- An unknown conversation gets 0 here and is then refused by the foreign key.
CREATE FUNCTION assign_message_sequence_number() RETURNS trigger AS $$
BEGIN
  UPDATE conversations SET last_message_sequence = last_message_sequence + 1
  WHERE id = NEW.conversation_id AND business_id = NEW.business_id
  RETURNING last_message_sequence INTO NEW.sequence_number;
  IF NOT FOUND THEN
    NEW.sequence_number := 0;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER messages_assign_sequence_number
  BEFORE INSERT ON messages
  FOR EACH ROW EXECUTE FUNCTION assign_message_sequence_number();

ALTER TABLE messages ALTER COLUMN sequence_number SET NOT NULL;
ALTER TABLE messages ADD CONSTRAINT messages_conversation_sequence_key UNIQUE (conversation_id, sequence_number);
