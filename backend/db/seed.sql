-- Idempotent seed data for local development. Demo business "Acme Shoes" (full demo data arrives in week 3).
-- The widget key must match the format the widget API accepts: "wk_" followed by 32 lowercase hex characters.
-- This key is public demo data for local use only; real businesses get a random key at sign-up.
-- A database seeded with the old malformed key (wk_acme_demo_local_only) is moved to the new key.
INSERT INTO businesses (name, slug, widget_key)
VALUES ('Acme Shoes', 'acme-shoes', 'wk_ace5ace5ace5ace5ace5ace5ace5ace5')
ON CONFLICT (slug) DO UPDATE
  SET widget_key = EXCLUDED.widget_key
  WHERE businesses.widget_key = 'wk_acme_demo_local_only';


-- AI configuration (#40): settings row plus version 1, only when the demo business has none yet.
INSERT INTO business_ai_settings (business_id, brand_voice_guidelines)
SELECT id, 'Friendly, concise and professional' FROM businesses WHERE slug = 'acme-shoes'
ON CONFLICT (business_id) DO NOTHING;

INSERT INTO business_config_versions (business_id, version_number, snapshot)
SELECT businesses.id, 1, jsonb_build_object(
  'settings', jsonb_build_object(
    'brandVoiceGuidelines', business_ai_settings.brand_voice_guidelines,
    'aiInstructions', business_ai_settings.ai_instructions,
    'escalationRules', business_ai_settings.escalation_rules,
    'defaultMode', business_ai_settings.default_mode,
    'copilotBypassPolicy', business_ai_settings.copilot_bypass_policy,
    'modelTier', business_ai_settings.model_tier),
  'rules', '[]'::jsonb)
FROM businesses
JOIN business_ai_settings ON business_ai_settings.business_id = businesses.id
WHERE businesses.slug = 'acme-shoes' AND businesses.active_config_version_id IS NULL
ON CONFLICT (business_id, version_number) DO NOTHING;

UPDATE businesses
SET active_config_version_id = business_config_versions.id
FROM business_config_versions
WHERE businesses.slug = 'acme-shoes'
  AND businesses.active_config_version_id IS NULL
  AND business_config_versions.business_id = businesses.id
  AND business_config_versions.version_number = 1;
