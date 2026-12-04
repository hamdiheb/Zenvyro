-- Duplicate message delivery (#34). Each key below lets a retried write find the message it already made,
-- so a retry never inserts a second row.
--   client_message_id         a UUID the widget or inbox makes per message and reuses on every retry.
--                             Unique per conversation, only when set.
--   source_draft_revision_id  the draft revision whose approval sent this message: one approval, one message (#42).
--   ai_run_id                 the AI run that wrote this message: one run, one message (#44).
-- The last two have no foreign key yet: their tables arrive with #42 and #44, which add the keys.
-- A UNIQUE column allows any number of NULLs, so messages without these keys are not affected.

ALTER TABLE messages ADD COLUMN client_message_id uuid;
ALTER TABLE messages ADD COLUMN source_draft_revision_id uuid;
ALTER TABLE messages ADD COLUMN ai_run_id uuid;

CREATE UNIQUE INDEX messages_conversation_client_message_id_key
  ON messages (conversation_id, client_message_id)
  WHERE client_message_id IS NOT NULL;

ALTER TABLE messages ADD CONSTRAINT messages_source_draft_revision_id_key UNIQUE (source_draft_revision_id);
ALTER TABLE messages ADD CONSTRAINT messages_ai_run_id_key UNIQUE (ai_run_id);
