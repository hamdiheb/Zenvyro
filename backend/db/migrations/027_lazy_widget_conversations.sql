-- Issue #167: opening the chat no longer creates a customer and a conversation. The session starts alone and
-- the visitor's first message creates both, so both columns are empty until then (always together).
ALTER TABLE widget_sessions ALTER COLUMN customer_id DROP NOT NULL;
ALTER TABLE widget_sessions ALTER COLUMN conversation_id DROP NOT NULL;
ALTER TABLE widget_sessions ADD CONSTRAINT widget_sessions_customer_with_conversation_check
  CHECK ((customer_id IS NULL) = (conversation_id IS NULL));

-- What the visitor gave in the form, kept only until the first message moves it to the customer.
-- Sessions that end without a message are deleted when they expire (jobs/workspaceDeletionJob.js).
ALTER TABLE widget_sessions ADD COLUMN visitor_name text;
ALTER TABLE widget_sessions ADD COLUMN visitor_email text;
-- Issue #154: the country code from the hosting provider. The IP address is never stored or sent anywhere.
ALTER TABLE widget_sessions ADD COLUMN visitor_country_code text
  CHECK (visitor_country_code ~ '^[A-Z]{2}$');
