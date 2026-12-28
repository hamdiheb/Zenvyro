-- Issue #228: email a reply to a visitor who has left, and a help tab with public articles in the chat.

-- Both are off until an owner or admin switches them on.
ALTER TABLE widget_settings
  ADD COLUMN email_replies boolean NOT NULL DEFAULT false,
  ADD COLUMN show_help_center boolean NOT NULL DEFAULT false;

-- When the visitor's chat was last connected, and the website it runs on (for the link in the email).
ALTER TABLE widget_sessions
  ADD COLUMN last_seen_at timestamptz,
  ADD COLUMN embed_origin text CHECK (char_length(embed_origin) <= 300);

-- The last message that an email covered, so no reply is emailed twice.
ALTER TABLE conversations ADD COLUMN replies_emailed_through integer NOT NULL DEFAULT 0;

-- Articles are for the team and the AI. Only the ones marked public show in the chat.
ALTER TABLE knowledge_articles ADD COLUMN is_public boolean NOT NULL DEFAULT false;
