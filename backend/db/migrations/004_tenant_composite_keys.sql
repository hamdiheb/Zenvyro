-- Tenant isolation: composite foreign keys (business_id, x_id).
-- Until now a reference between two tenant tables was checked on its id alone, so a row in business A
-- could point at a customer, agent, team, label, message or conversation of business B. This migration:
--   1. adds business_id to the child tables that lack it (messages, conversation_labels,
--      internal_notes, message_verifications), backfilled from their conversation,
--   2. makes (business_id, id) unique on the parent tables,
--   3. replaces each single-column reference between tenant tables with a composite foreign key,
--      so the database rejects a link that crosses businesses.
-- The migration runner runs this file in one transaction. If existing rows already cross businesses, the
-- composite foreign key fails with error 23503 and nothing is applied. Fix those rows, then rerun.

-- 1. business_id on child tables, backfilled from the conversation.
ALTER TABLE messages ADD COLUMN business_id uuid;
UPDATE messages
SET business_id = conversations.business_id
FROM conversations
WHERE conversations.id = messages.conversation_id;
ALTER TABLE messages ALTER COLUMN business_id SET NOT NULL;

ALTER TABLE conversation_labels ADD COLUMN business_id uuid;
UPDATE conversation_labels
SET business_id = conversations.business_id
FROM conversations
WHERE conversations.id = conversation_labels.conversation_id;
ALTER TABLE conversation_labels ALTER COLUMN business_id SET NOT NULL;

ALTER TABLE internal_notes ADD COLUMN business_id uuid;
UPDATE internal_notes
SET business_id = conversations.business_id
FROM conversations
WHERE conversations.id = internal_notes.conversation_id;
ALTER TABLE internal_notes ALTER COLUMN business_id SET NOT NULL;

ALTER TABLE message_verifications ADD COLUMN business_id uuid;
UPDATE message_verifications
SET business_id = conversations.business_id
FROM conversations
WHERE conversations.id = message_verifications.conversation_id;
ALTER TABLE message_verifications ALTER COLUMN business_id SET NOT NULL;

-- 2. Parent keys that composite foreign keys can reference.
ALTER TABLE customers ADD CONSTRAINT customers_business_id_id_key UNIQUE (business_id, id);
ALTER TABLE users ADD CONSTRAINT users_business_id_id_key UNIQUE (business_id, id);
ALTER TABLE teams ADD CONSTRAINT teams_business_id_id_key UNIQUE (business_id, id);
ALTER TABLE labels ADD CONSTRAINT labels_business_id_id_key UNIQUE (business_id, id);
ALTER TABLE conversations ADD CONSTRAINT conversations_business_id_id_key UNIQUE (business_id, id);
ALTER TABLE messages ADD CONSTRAINT messages_business_id_id_key UNIQUE (business_id, id);

-- 3. Remove the single-column references. Their default names are <table>_<column>_fkey.
ALTER TABLE conversations DROP CONSTRAINT conversations_customer_id_fkey;
ALTER TABLE conversations DROP CONSTRAINT conversations_assigned_agent_id_fkey;
ALTER TABLE conversations DROP CONSTRAINT conversations_team_id_fkey;
ALTER TABLE messages DROP CONSTRAINT messages_conversation_id_fkey;
ALTER TABLE conversation_labels DROP CONSTRAINT conversation_labels_conversation_id_fkey;
ALTER TABLE conversation_labels DROP CONSTRAINT conversation_labels_label_id_fkey;
ALTER TABLE internal_notes DROP CONSTRAINT internal_notes_conversation_id_fkey;
ALTER TABLE internal_notes DROP CONSTRAINT internal_notes_author_user_id_fkey;
ALTER TABLE message_verifications DROP CONSTRAINT message_verifications_conversation_id_fkey;
ALTER TABLE message_verifications DROP CONSTRAINT message_verifications_message_id_fkey;
ALTER TABLE ai_events DROP CONSTRAINT ai_events_conversation_id_fkey;
ALTER TABLE widget_sessions DROP CONSTRAINT widget_sessions_customer_id_fkey;
ALTER TABLE widget_sessions DROP CONSTRAINT widget_sessions_conversation_id_fkey;
ALTER TABLE user_invitations DROP CONSTRAINT user_invitations_invited_by_user_id_fkey;

-- 4. Composite foreign keys. A nullable column (for example assigned_agent_id) is checked only when it
-- has a value. ON DELETE SET NULL names the column so business_id is never cleared.
ALTER TABLE conversations ADD CONSTRAINT conversations_business_customer_fkey
  FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id) ON DELETE CASCADE;
ALTER TABLE conversations ADD CONSTRAINT conversations_business_assigned_agent_fkey
  FOREIGN KEY (business_id, assigned_agent_id) REFERENCES users (business_id, id) ON DELETE SET NULL (assigned_agent_id);
ALTER TABLE conversations ADD CONSTRAINT conversations_business_team_fkey
  FOREIGN KEY (business_id, team_id) REFERENCES teams (business_id, id) ON DELETE SET NULL (team_id);

ALTER TABLE messages ADD CONSTRAINT messages_business_conversation_fkey
  FOREIGN KEY (business_id, conversation_id) REFERENCES conversations (business_id, id) ON DELETE CASCADE;

ALTER TABLE conversation_labels ADD CONSTRAINT conversation_labels_business_conversation_fkey
  FOREIGN KEY (business_id, conversation_id) REFERENCES conversations (business_id, id) ON DELETE CASCADE;
ALTER TABLE conversation_labels ADD CONSTRAINT conversation_labels_business_label_fkey
  FOREIGN KEY (business_id, label_id) REFERENCES labels (business_id, id) ON DELETE CASCADE;

ALTER TABLE internal_notes ADD CONSTRAINT internal_notes_business_conversation_fkey
  FOREIGN KEY (business_id, conversation_id) REFERENCES conversations (business_id, id) ON DELETE CASCADE;
ALTER TABLE internal_notes ADD CONSTRAINT internal_notes_business_author_fkey
  FOREIGN KEY (business_id, author_user_id) REFERENCES users (business_id, id) ON DELETE SET NULL (author_user_id);

ALTER TABLE message_verifications ADD CONSTRAINT message_verifications_business_conversation_fkey
  FOREIGN KEY (business_id, conversation_id) REFERENCES conversations (business_id, id) ON DELETE CASCADE;
ALTER TABLE message_verifications ADD CONSTRAINT message_verifications_business_message_fkey
  FOREIGN KEY (business_id, message_id) REFERENCES messages (business_id, id) ON DELETE SET NULL (message_id);

ALTER TABLE ai_events ADD CONSTRAINT ai_events_business_conversation_fkey
  FOREIGN KEY (business_id, conversation_id) REFERENCES conversations (business_id, id) ON DELETE CASCADE;

ALTER TABLE widget_sessions ADD CONSTRAINT widget_sessions_business_customer_fkey
  FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id) ON DELETE CASCADE;
ALTER TABLE widget_sessions ADD CONSTRAINT widget_sessions_business_conversation_fkey
  FOREIGN KEY (business_id, conversation_id) REFERENCES conversations (business_id, id) ON DELETE CASCADE;

ALTER TABLE user_invitations ADD CONSTRAINT user_invitations_business_inviter_fkey
  FOREIGN KEY (business_id, invited_by_user_id) REFERENCES users (business_id, id) ON DELETE SET NULL (invited_by_user_id);

-- 5. Lookup index for deleting a label. The existing indexes still serve the other checks.
CREATE INDEX conversation_labels_business_label_idx ON conversation_labels (business_id, label_id);
