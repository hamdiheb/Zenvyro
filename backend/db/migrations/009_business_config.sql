-- Business AI configuration with versioned snapshots (#40).
--   business_ai_settings    one typed row per business: brand voice, AI instructions, escalation rules,
--                           default conversation mode, Copilot policy and model tier.
--   business_config_versions
--                           immutable compiled snapshot (settings + rules) written on every save of the
--                           settings or of a rule. businesses.active_config_version_id points at the latest.
--                           ai_runs.config_version_id now has its foreign key, so every AI output can be
--                           reproduced against the exact configuration it used.
--   knowledge_articles      gains a language. Articles are not snapshotted: ai_runs records the ids retrieved.
--   businesses.brand_tone and businesses.settings are retired (nothing ever read them).

CREATE TABLE business_ai_settings (
  business_id uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  brand_voice_guidelines text NOT NULL DEFAULT '',
  ai_instructions text NOT NULL DEFAULT '',
  escalation_rules jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(escalation_rules) = 'array'),
  default_mode text NOT NULL DEFAULT 'human' CHECK (default_mode IN ('ai', 'human')),
  copilot_bypass_policy text NOT NULL DEFAULT 'not_allowed'
    CHECK (copilot_bypass_policy IN ('not_allowed', 'managers_only', 'all_staff')),
  model_tier text NOT NULL DEFAULT 'standard' CHECK (model_tier IN ('economy', 'standard', 'premium')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE business_config_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  version_number integer NOT NULL CHECK (version_number >= 1),
  snapshot jsonb NOT NULL,
  created_by_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT business_config_versions_business_id_id_key UNIQUE (business_id, id),
  CONSTRAINT business_config_versions_business_number_key UNIQUE (business_id, version_number),
  CONSTRAINT business_config_versions_business_created_by_fkey
    FOREIGN KEY (business_id, created_by_user_id) REFERENCES users (business_id, id)
    ON DELETE SET NULL (created_by_user_id)
);

-- A snapshot never changes once written. Deleting a whole business still cascades.
CREATE FUNCTION reject_business_config_version_update() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'business_config_versions rows are immutable';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER business_config_versions_immutable
  BEFORE UPDATE ON business_config_versions
  FOR EACH ROW EXECUTE FUNCTION reject_business_config_version_update();

ALTER TABLE businesses ADD COLUMN active_config_version_id uuid;
ALTER TABLE businesses ADD CONSTRAINT businesses_active_config_version_fkey
  FOREIGN KEY (id, active_config_version_id) REFERENCES business_config_versions (business_id, id);

ALTER TABLE ai_runs ADD CONSTRAINT ai_runs_business_config_version_fkey
  FOREIGN KEY (business_id, config_version_id) REFERENCES business_config_versions (business_id, id);

ALTER TABLE knowledge_articles ADD COLUMN language text NOT NULL DEFAULT 'en' CHECK (language ~ '^[a-z]{2}$');

-- Existing businesses: carry brand_tone over, then write version 1 of the configuration.
INSERT INTO business_ai_settings (business_id, brand_voice_guidelines)
SELECT id, brand_tone FROM businesses;

INSERT INTO business_config_versions (business_id, version_number, snapshot)
SELECT businesses.id,
       1,
       jsonb_build_object(
         'settings', jsonb_build_object(
           'brandVoiceGuidelines', business_ai_settings.brand_voice_guidelines,
           'aiInstructions', business_ai_settings.ai_instructions,
           'escalationRules', business_ai_settings.escalation_rules,
           'defaultMode', business_ai_settings.default_mode,
           'copilotBypassPolicy', business_ai_settings.copilot_bypass_policy,
           'modelTier', business_ai_settings.model_tier
         ),
         'rules', COALESCE(
           (SELECT jsonb_agg(jsonb_build_object(
                     'id', business_rules.id,
                     'title', business_rules.title,
                     'description', business_rules.description,
                     'severity', business_rules.severity,
                     'isEnabled', business_rules.is_enabled)
                   ORDER BY business_rules.created_at, business_rules.id)
            FROM business_rules
            WHERE business_rules.business_id = businesses.id),
           '[]'::jsonb)
       )
FROM businesses
JOIN business_ai_settings ON business_ai_settings.business_id = businesses.id;

UPDATE businesses
SET active_config_version_id = business_config_versions.id
FROM business_config_versions
WHERE business_config_versions.business_id = businesses.id AND business_config_versions.version_number = 1;

ALTER TABLE businesses DROP COLUMN brand_tone, DROP COLUMN settings;

