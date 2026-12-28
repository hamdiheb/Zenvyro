-- Issue #241: the setup checklist is kept on the server, and a real install of the widget marks its step done.

-- No row means: the widget was never seen on a website, and the checklist was not dismissed.
-- A separate table, so visitors' page loads never write to the businesses row.
CREATE TABLE onboarding_state (
  business_id uuid PRIMARY KEY REFERENCES businesses (id) ON DELETE CASCADE,
  widget_first_seen_at timestamptz,
  widget_last_seen_at timestamptz,
  widget_origin text CHECK (char_length(widget_origin) <= 300),
  checklist_dismissed_at timestamptz,
  CONSTRAINT onboarding_state_widget_seen_pair CHECK ((widget_first_seen_at IS NULL) = (widget_last_seen_at IS NULL))
);
