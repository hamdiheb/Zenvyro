-- Issue #208: how the chat widget looks and behaves, per business. No row means every default.
-- business_hours: null (the team is always available) or { monday: { open: '09:00', close: '18:00' } | null, ... }, read in `timezone`.
CREATE TABLE widget_settings (
  business_id uuid PRIMARY KEY REFERENCES businesses (id) ON DELETE CASCADE,
  brand_color text CHECK (brand_color ~ '^#[0-9a-f]{6}$'),
  position text NOT NULL DEFAULT 'right' CHECK (position IN ('left', 'right')),
  greeting text CHECK (char_length(greeting) BETWEEN 1 AND 300),
  launcher_text text CHECK (char_length(launcher_text) BETWEEN 1 AND 40),
  reply_time_text text CHECK (char_length(reply_time_text) BETWEEN 1 AND 80),
  require_name boolean NOT NULL DEFAULT false,
  require_email boolean NOT NULL DEFAULT false,
  offline_message text CHECK (char_length(offline_message) BETWEEN 1 AND 500),
  timezone text NOT NULL DEFAULT 'UTC' CHECK (char_length(timezone) BETWEEN 1 AND 64),
  business_hours jsonb,
  show_online_status boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
