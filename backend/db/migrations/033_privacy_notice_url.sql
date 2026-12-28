-- Issue #209: the business's own privacy notice, linked in the chat form before a visitor gives a name or an email.
-- NULL: no link. The widget puts it in a link on other websites, so only https addresses are stored.
ALTER TABLE businesses ADD COLUMN privacy_notice_url text
  CONSTRAINT businesses_privacy_notice_url_check CHECK (privacy_notice_url LIKE 'https://%' AND length(privacy_notice_url) <= 500);
