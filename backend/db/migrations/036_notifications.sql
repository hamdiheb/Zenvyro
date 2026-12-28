-- Issue #224: what each staff member wants to be told, and which messages they have seen.
-- unread_since: older messages never count as unread. For existing staff that is now, for a new colleague the day they
-- join, so nobody starts with an inbox full of old "unread" conversations.
ALTER TABLE users
  ADD COLUMN notify_new_conversations boolean NOT NULL DEFAULT true,
  ADD COLUMN notify_needs_person boolean NOT NULL DEFAULT true,
  ADD COLUMN notify_assignments boolean NOT NULL DEFAULT true,
  ADD COLUMN unread_since timestamptz NOT NULL DEFAULT now();

-- The newest message each person has seen in a conversation (messages.sequence_number).
CREATE TABLE conversation_reads (
  business_id uuid NOT NULL,
  user_id uuid NOT NULL,
  conversation_id uuid NOT NULL,
  last_read_sequence integer NOT NULL CHECK (last_read_sequence >= 0),
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, conversation_id),
  CONSTRAINT conversation_reads_business_user_fkey
    FOREIGN KEY (business_id, user_id) REFERENCES users (business_id, id) ON DELETE CASCADE,
  CONSTRAINT conversation_reads_business_conversation_fkey
    FOREIGN KEY (business_id, conversation_id) REFERENCES conversations (business_id, id) ON DELETE CASCADE
);
CREATE INDEX conversation_reads_conversation_idx ON conversation_reads (business_id, conversation_id);
