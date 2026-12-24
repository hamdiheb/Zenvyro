-- Issue #202: a business can limit which websites may run its chat widget, and can replace its widget key.
--
-- allowed_widget_origins: origins such as https://shop.example. Empty means every website (the behaviour so far).
-- previous_widget_key: the key before the last rotation. It keeps working until previous_widget_key_expires_at,
-- so the business has time to update the snippet on its website. Rotating again replaces it.
ALTER TABLE businesses
  ADD COLUMN allowed_widget_origins text[] NOT NULL DEFAULT '{}',
  ADD COLUMN previous_widget_key text,
  ADD COLUMN previous_widget_key_expires_at timestamptz,
  ADD CONSTRAINT businesses_previous_widget_key_pair
    CHECK ((previous_widget_key IS NULL) = (previous_widget_key_expires_at IS NULL));

CREATE UNIQUE INDEX businesses_previous_widget_key_idx
  ON businesses (previous_widget_key)
  WHERE previous_widget_key IS NOT NULL;
