-- Zenvyro: full PostgreSQL schema (baseline).
-- Raw SQL only, no ORM. Tables are plural snake_case; timestamps end in _at; booleans start with is_, has_ or can_.
-- Applied once by the migration runner (node src/db/databaseCommands.js migrate). Later changes go in db/migrations/.
--
-- Tenant rule: every table that holds business data has business_id NOT NULL. Every reference from one
-- such table to another is a composite foreign key (business_id, x_id), so the database rejects a link
-- across businesses. The only single-column foreign keys to tenant data are the ones to businesses(id).
-- Tests enforce this rule (tests/tenantIsolation.test.js).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  widget_key text NOT NULL UNIQUE,
  -- The latest business_config_versions row (#40). Foreign key added below, once that table exists.
  active_config_version_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Months a resolved conversation is kept (#210).
  conversation_retention_months integer NOT NULL DEFAULT 24
    CONSTRAINT businesses_conversation_retention_months_check CHECK (conversation_retention_months BETWEEN 1 AND 120),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, name),
  CONSTRAINT teams_business_id_id_key UNIQUE (business_id, id)
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'agent')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_business_id_id_key UNIQUE (business_id, id)
);
CREATE INDEX users_business_id_idx ON users (business_id);

-- One row per login session. The HttpOnly cookie holds a random session token;
-- only its SHA-256 hash (token_hash) is stored. Logout deletes the row.
-- Sessions have no business_id: they belong to a user, and the user belongs to a business.
CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),  -- SHA-256 of the cookie's session token, hex
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '3 days'),
  CHECK (expires_at > created_at)
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  external_id text,
  name text NOT NULL,
  email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customers_business_id_id_key UNIQUE (business_id, id)
);
CREATE INDEX customers_business_id_idx ON customers (business_id);
-- Customer identity (see db/migrations/003_customers_unique_identity.sql).
-- Email is indexed but not unique: widget emails are unverified until #51.
CREATE UNIQUE INDEX customers_business_external_id_idx
  ON customers (business_id, external_id)
  WHERE external_id IS NOT NULL;
CREATE INDEX customers_business_lower_email_idx
  ON customers (business_id, lower(email))
  WHERE email IS NOT NULL;

CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL,
  channel text NOT NULL DEFAULT 'web_widget' CHECK (channel IN ('web_widget')),
  mode text NOT NULL DEFAULT 'human' CHECK (mode IN ('ai', 'human')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'pending', 'resolved', 'escalated')),
  assigned_agent_id uuid,
  team_id uuid,
  category text,
  sentiment text CHECK (sentiment IN ('positive', 'neutral', 'negative')),
  csat_score smallint CHECK (csat_score BETWEEN 1 AND 5),
  origin_detection_status text NOT NULL DEFAULT 'not_attempted'
    CHECK (origin_detection_status IN ('not_attempted', 'detected', 'unavailable', 'private_address')),
  origin_country_code char(2),
  origin_country_name text,
  origin_region text,
  origin_flag_image_url text,
  origin_languages jsonb NOT NULL DEFAULT '[]'::jsonb,
  origin_currencies jsonb NOT NULL DEFAULT '[]'::jsonb,
  origin_detected_at timestamptz,
  last_message_at timestamptz,
  resolved_at timestamptz,
  -- The latest escalation and the last mode change (#43). escalated_at and escalation_reason are kept after the
  -- conversation leaves escalated. Every change is also in conversation_events.
  escalated_at timestamptz,
  escalation_reason text CHECK (char_length(escalation_reason) <= 500),
  mode_changed_at timestamptz,
  -- The number of the newest message (#193). Written only by the trigger on messages.
  last_message_sequence integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT conversations_business_id_id_key UNIQUE (business_id, id),
  CONSTRAINT conversations_business_customer_fkey
    FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id) ON DELETE CASCADE,
  CONSTRAINT conversations_business_assigned_agent_fkey
    FOREIGN KEY (business_id, assigned_agent_id) REFERENCES users (business_id, id) ON DELETE SET NULL (assigned_agent_id),
  CONSTRAINT conversations_business_team_fkey
    FOREIGN KEY (business_id, team_id) REFERENCES teams (business_id, id) ON DELETE SET NULL (team_id)
);
CREATE INDEX conversations_business_status_idx ON conversations (business_id, status);
CREATE INDEX conversations_business_assigned_agent_idx ON conversations (business_id, assigned_agent_id);
CREATE INDEX conversations_customer_id_idx ON conversations (customer_id);
CREATE INDEX conversations_business_last_message_idx ON conversations (business_id, last_message_at DESC, id DESC);
CREATE INDEX conversations_resolved_at_idx ON conversations (resolved_at) WHERE status = 'resolved';

-- Sender: a customer message sets sender_customer_id, an agent message sets sender_user_id, and ai or system
-- messages set neither. Deleting a staff member clears sender_user_id and keeps the message.
CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  conversation_id uuid NOT NULL,
  sender_type text NOT NULL CHECK (sender_type IN ('customer', 'ai', 'agent', 'system')),
  sender_customer_id uuid,
  sender_user_id uuid,
  body text NOT NULL,
  original_body text,
  -- Idempotency keys (#34): a retried write finds the message it already made instead of adding a row.
  client_message_id uuid,
  source_draft_revision_id uuid,
  ai_run_id uuid,
  -- 1, 2, 3 inside each conversation (#193), set by the trigger below.
  sequence_number integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT messages_business_id_id_key UNIQUE (business_id, id),
  CONSTRAINT messages_conversation_sequence_key UNIQUE (conversation_id, sequence_number),
  CONSTRAINT messages_source_draft_revision_id_key UNIQUE (source_draft_revision_id),
  CONSTRAINT messages_ai_run_id_key UNIQUE (ai_run_id),
  CONSTRAINT messages_business_conversation_fkey
    FOREIGN KEY (business_id, conversation_id) REFERENCES conversations (business_id, id) ON DELETE CASCADE,
  CONSTRAINT messages_business_sender_customer_fkey
    FOREIGN KEY (business_id, sender_customer_id) REFERENCES customers (business_id, id) ON DELETE SET NULL (sender_customer_id),
  CONSTRAINT messages_business_sender_user_fkey
    FOREIGN KEY (business_id, sender_user_id) REFERENCES users (business_id, id) ON DELETE SET NULL (sender_user_id),
  CONSTRAINT messages_sender_matches_type_check CHECK (
    num_nonnulls(sender_customer_id, sender_user_id) <= 1
    AND (sender_type <> 'customer' OR sender_user_id IS NULL)
    AND (sender_type <> 'agent' OR sender_customer_id IS NULL)
    AND (sender_type NOT IN ('ai', 'system') OR (sender_customer_id IS NULL AND sender_user_id IS NULL))
  )
);
CREATE INDEX messages_conversation_created_idx ON messages (conversation_id, created_at);
CREATE UNIQUE INDEX messages_conversation_client_message_id_key
  ON messages (conversation_id, client_message_id)
  WHERE client_message_id IS NOT NULL;

-- The database numbers every message, so no writer can forget it. The update locks the conversation row, so two
-- messages never get the same number and a message is never visible before one with a lower number.
-- An unknown conversation gets 0 here and is then refused by the foreign key.
CREATE FUNCTION assign_message_sequence_number() RETURNS trigger AS $$
BEGIN
  UPDATE conversations SET last_message_sequence = last_message_sequence + 1
  WHERE id = NEW.conversation_id AND business_id = NEW.business_id
  RETURNING last_message_sequence INTO NEW.sequence_number;
  IF NOT FOUND THEN
    NEW.sequence_number := 0;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER messages_assign_sequence_number
  BEFORE INSERT ON messages
  FOR EACH ROW EXECUTE FUNCTION assign_message_sequence_number();

CREATE TABLE business_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL,
  severity text NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  is_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX business_rules_business_id_idx ON business_rules (business_id);

CREATE TABLE knowledge_articles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL,
  tags text[] NOT NULL DEFAULT '{}',
  language text NOT NULL DEFAULT 'en' CHECK (language ~ '^[a-z]{2}$'),
  search_vector tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(body, '')), 'B')
  ) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX knowledge_articles_search_vector_idx ON knowledge_articles USING GIN (search_vector);
CREATE INDEX knowledge_articles_business_id_idx ON knowledge_articles (business_id);

-- Business AI configuration (#40): one typed settings row per business, and an immutable snapshot
-- (settings + rules) written on every save. See db/migrations/009_business_config.sql.
CREATE TABLE business_ai_settings (
  business_id uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  brand_voice_guidelines text NOT NULL DEFAULT '',
  ai_instructions text NOT NULL DEFAULT '',
  escalation_rules jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(escalation_rules) = 'array'),
  default_mode text NOT NULL DEFAULT 'human' CHECK (default_mode IN ('ai', 'human')),
  copilot_bypass_policy text NOT NULL DEFAULT 'not_allowed'
    CHECK (copilot_bypass_policy IN ('not_allowed', 'managers_only', 'all_staff')),
  model_tier text NOT NULL DEFAULT 'standard' CHECK (model_tier IN ('economy', 'standard', 'premium')),
  -- Q8 (#43): who may hand a conversation back to the AI. Any staff member may take one over.
  hand_back_policy text NOT NULL DEFAULT 'all_staff' CHECK (hand_back_policy IN ('all_staff', 'managers_only')),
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
CREATE FUNCTION reject_business_config_version_update() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'business_config_versions rows are immutable';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER business_config_versions_immutable
  BEFORE UPDATE ON business_config_versions
  FOR EACH ROW EXECUTE FUNCTION reject_business_config_version_update();

ALTER TABLE businesses ADD CONSTRAINT businesses_active_config_version_fkey
  FOREIGN KEY (id, active_config_version_id) REFERENCES business_config_versions (business_id, id);

CREATE TABLE ai_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  conversation_id uuid,
  purpose text NOT NULL
    CHECK (purpose IN ('draft_review', 'autopilot_reply', 'reply_review', 'handoff_summary')),
  status text NOT NULL CHECK (status IN ('succeeded', 'failed')),
  provider text NOT NULL,
  model text NOT NULL,
  prompt_version text NOT NULL,
  config_version_id uuid,
  retrieved_article_ids uuid[] NOT NULL DEFAULT '{}',
  input_tokens integer CHECK (input_tokens >= 0),
  output_tokens integer CHECK (output_tokens >= 0),
  latency_in_milliseconds integer CHECK (latency_in_milliseconds >= 0),
  attempts integer NOT NULL DEFAULT 1 CHECK (attempts >= 1),
  error_code text,
  request_payload jsonb,
  response_payload jsonb,
  payloads_purged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_runs_business_id_id_key UNIQUE (business_id, id),
  CONSTRAINT ai_runs_business_conversation_fkey
    FOREIGN KEY (business_id, conversation_id) REFERENCES conversations (business_id, id) ON DELETE CASCADE,
  CONSTRAINT ai_runs_business_config_version_fkey
    FOREIGN KEY (business_id, config_version_id) REFERENCES business_config_versions (business_id, id),
  CONSTRAINT ai_runs_error_code_matches_status
    CHECK ((status = 'failed') = (error_code IS NOT NULL))
);
CREATE INDEX ai_runs_business_created_at_idx ON ai_runs (business_id, created_at);
CREATE INDEX ai_runs_conversation_idx ON ai_runs (business_id, conversation_id, created_at);
CREATE INDEX ai_runs_unpurged_created_at_idx ON ai_runs (created_at) WHERE payloads_purged_at IS NULL;

-- Copilot drafts and the conversation audit (#42). See db/migrations/010_message_drafts.sql.
CREATE TABLE message_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL,
  author_user_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'in_review'
    CHECK (status IN ('in_review', 'awaiting_approval', 'review_failed', 'sent', 'discarded')),
  current_revision_id uuid,
  lock_version integer NOT NULL DEFAULT 0 CHECK (lock_version >= 0),
  approved_revision_id uuid,
  approved_by_user_id uuid,
  approved_at timestamptz,
  discard_reason text CHECK (discard_reason IN ('agent', 'mode_changed', 'conversation_resolved')),
  discarded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT message_drafts_business_id_id_key UNIQUE (business_id, id),
  CONSTRAINT message_drafts_business_conversation_fkey
    FOREIGN KEY (business_id, conversation_id) REFERENCES conversations (business_id, id) ON DELETE CASCADE,
  CONSTRAINT message_drafts_business_author_fkey
    FOREIGN KEY (business_id, author_user_id) REFERENCES users (business_id, id) ON DELETE CASCADE,
  CONSTRAINT message_drafts_business_approved_by_fkey
    FOREIGN KEY (business_id, approved_by_user_id) REFERENCES users (business_id, id)
    ON DELETE SET NULL (approved_by_user_id),
  CONSTRAINT message_drafts_sent_has_approval_check
    CHECK ((status = 'sent') = (approved_revision_id IS NOT NULL AND approved_at IS NOT NULL)),
  CONSTRAINT message_drafts_discarded_has_reason_check
    CHECK ((status = 'discarded') = (discard_reason IS NOT NULL AND discarded_at IS NOT NULL))
);
CREATE UNIQUE INDEX message_drafts_one_active_per_author
  ON message_drafts (conversation_id, author_user_id)
  WHERE status IN ('in_review', 'awaiting_approval', 'review_failed');
CREATE INDEX message_drafts_conversation_idx ON message_drafts (business_id, conversation_id, status);

CREATE TABLE message_draft_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  draft_id uuid NOT NULL,
  revision_number integer NOT NULL CHECK (revision_number >= 1),
  input_body text NOT NULL,
  created_by_user_id uuid,
  review_status text NOT NULL DEFAULT 'queued'
    CHECK (review_status IN ('queued', 'completed', 'failed', 'superseded')),
  review_coverage text CHECK (review_coverage IN ('full', 'deterministic_only')),
  suggested_body text,
  grammar_status text CHECK (grammar_status IN ('passed', 'failed', 'needs_improvement')),
  policy_status text CHECK (policy_status IN ('passed', 'failed', 'needs_improvement')),
  tone_status text CHECK (tone_status IN ('passed', 'failed', 'needs_improvement')),
  issues jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(issues) = 'array'),
  changes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(changes) = 'array'),
  is_meaning_preserved boolean,
  is_blocking boolean NOT NULL DEFAULT false,
  review_error text,
  reviewed_against_message_id uuid,
  config_version_id uuid,
  prompt_version text,
  ai_run_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  CONSTRAINT message_draft_revisions_business_id_id_key UNIQUE (business_id, id),
  CONSTRAINT message_draft_revisions_draft_number_key UNIQUE (draft_id, revision_number),
  CONSTRAINT message_draft_revisions_business_draft_fkey
    FOREIGN KEY (business_id, draft_id) REFERENCES message_drafts (business_id, id) ON DELETE CASCADE,
  CONSTRAINT message_draft_revisions_business_created_by_fkey
    FOREIGN KEY (business_id, created_by_user_id) REFERENCES users (business_id, id)
    ON DELETE SET NULL (created_by_user_id),
  CONSTRAINT message_draft_revisions_business_reviewed_against_fkey
    FOREIGN KEY (business_id, reviewed_against_message_id) REFERENCES messages (business_id, id)
    ON DELETE SET NULL (reviewed_against_message_id),
  CONSTRAINT message_draft_revisions_business_config_version_fkey
    FOREIGN KEY (business_id, config_version_id) REFERENCES business_config_versions (business_id, id),
  CONSTRAINT message_draft_revisions_business_ai_run_fkey
    FOREIGN KEY (business_id, ai_run_id) REFERENCES ai_runs (business_id, id) ON DELETE SET NULL (ai_run_id),
  -- A review that ran (completed or failed) records when. A queued or superseded revision was never reviewed.
  CONSTRAINT message_draft_revisions_reviewed_at_check
    CHECK ((review_status IN ('completed', 'failed')) = (reviewed_at IS NOT NULL))
);
CREATE INDEX message_draft_revisions_draft_idx ON message_draft_revisions (business_id, draft_id, revision_number);

ALTER TABLE message_drafts ADD CONSTRAINT message_drafts_business_current_revision_fkey
  FOREIGN KEY (business_id, current_revision_id) REFERENCES message_draft_revisions (business_id, id);
ALTER TABLE message_drafts ADD CONSTRAINT message_drafts_business_approved_revision_fkey
  FOREIGN KEY (business_id, approved_revision_id) REFERENCES message_draft_revisions (business_id, id);

-- I-H7: a revision is append-only. The text, its author and its place never change. The review result is
-- written once: only a queued revision may change, and only its review columns. The one change allowed on a
-- final row is ON DELETE SET NULL clearing a reference (a deleted staff member, message or AI run).
CREATE FUNCTION guard_message_draft_revision_update() RETURNS trigger AS $$
BEGIN
  IF OLD.review_status <> 'queued' THEN
    IF (to_jsonb(NEW) - 'created_by_user_id' - 'reviewed_against_message_id' - 'ai_run_id')
         = (to_jsonb(OLD) - 'created_by_user_id' - 'reviewed_against_message_id' - 'ai_run_id')
       AND (NEW.created_by_user_id IS NULL OR NEW.created_by_user_id = OLD.created_by_user_id)
       AND (NEW.reviewed_against_message_id IS NULL OR NEW.reviewed_against_message_id = OLD.reviewed_against_message_id)
       AND (NEW.ai_run_id IS NULL OR NEW.ai_run_id = OLD.ai_run_id) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'message_draft_revisions row % is final (review_status %)', OLD.id, OLD.review_status;
  END IF;
  IF NEW.input_body IS DISTINCT FROM OLD.input_body
     OR NEW.draft_id IS DISTINCT FROM OLD.draft_id
     OR NEW.business_id IS DISTINCT FROM OLD.business_id
     OR NEW.revision_number IS DISTINCT FROM OLD.revision_number
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'message_draft_revisions text and identity are immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER message_draft_revisions_append_only
  BEFORE UPDATE ON message_draft_revisions
  FOR EACH ROW EXECUTE FUNCTION guard_message_draft_revision_update();

ALTER TABLE messages ADD CONSTRAINT messages_business_source_draft_revision_fkey
  FOREIGN KEY (business_id, source_draft_revision_id) REFERENCES message_draft_revisions (business_id, id);

CREATE TABLE conversation_events (
  id bigserial PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL,
  event_type text NOT NULL CONSTRAINT conversation_events_event_type_check
    CHECK (event_type IN ('mode_changed', 'status_changed', 'assigned', 'escalated', 'draft_sent', 'review_bypassed')),
  actor_type text NOT NULL CHECK (actor_type IN ('agent', 'ai', 'system', 'customer')),
  actor_user_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT conversation_events_business_conversation_fkey
    FOREIGN KEY (business_id, conversation_id) REFERENCES conversations (business_id, id) ON DELETE CASCADE,
  CONSTRAINT conversation_events_business_actor_user_fkey
    FOREIGN KEY (business_id, actor_user_id) REFERENCES users (business_id, id) ON DELETE SET NULL (actor_user_id)
);
CREATE INDEX conversation_events_conversation_idx ON conversation_events (business_id, conversation_id, created_at);
CREATE INDEX conversation_events_type_idx ON conversation_events (business_id, event_type, created_at);

-- Events are never edited. The one change allowed is ON DELETE SET NULL clearing a deleted staff member.
CREATE FUNCTION reject_conversation_event_update() RETURNS trigger AS $$
BEGIN
  IF NEW.actor_user_id IS NULL
     AND (to_jsonb(NEW) - 'actor_user_id') = (to_jsonb(OLD) - 'actor_user_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'conversation_events rows are append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER conversation_events_append_only
  BEFORE UPDATE ON conversation_events
  FOR EACH ROW EXECUTE FUNCTION reject_conversation_event_update();

CREATE TABLE labels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  color_hex text NOT NULL DEFAULT '#4a6cf7' CHECK (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, name),
  CONSTRAINT labels_business_id_id_key UNIQUE (business_id, id)
);

CREATE TABLE conversation_labels (
  business_id uuid NOT NULL,
  conversation_id uuid NOT NULL,
  label_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, label_id),
  CONSTRAINT conversation_labels_business_conversation_fkey
    FOREIGN KEY (business_id, conversation_id) REFERENCES conversations (business_id, id) ON DELETE CASCADE,
  CONSTRAINT conversation_labels_business_label_fkey
    FOREIGN KEY (business_id, label_id) REFERENCES labels (business_id, id) ON DELETE CASCADE
);
CREATE INDEX conversation_labels_business_label_idx ON conversation_labels (business_id, label_id);

CREATE TABLE canned_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  shortcut_text text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, shortcut_text)
);

CREATE TABLE internal_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  conversation_id uuid NOT NULL,
  author_user_id uuid,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT internal_notes_business_conversation_fkey
    FOREIGN KEY (business_id, conversation_id) REFERENCES conversations (business_id, id) ON DELETE CASCADE,
  CONSTRAINT internal_notes_business_author_fkey
    FOREIGN KEY (business_id, author_user_id) REFERENCES users (business_id, id) ON DELETE SET NULL (author_user_id)
);
CREATE INDEX internal_notes_conversation_idx ON internal_notes (conversation_id);

-- Anonymous chat sessions for the embeddable customer widget (see db/migrations/002_widget_sessions.sql).
-- The customer and the conversation are created by the visitor's first message (027_lazy_widget_conversations.sql).
CREATE TABLE widget_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id uuid,
  conversation_id uuid,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  visitor_name text,
  visitor_email text,
  visitor_country_code text CHECK (visitor_country_code ~ '^[A-Z]{2}$'),
  CONSTRAINT widget_sessions_customer_with_conversation_check
    CHECK ((customer_id IS NULL) = (conversation_id IS NULL)),
  CHECK (expires_at > created_at),
  CONSTRAINT widget_sessions_business_customer_fkey
    FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id) ON DELETE CASCADE,
  CONSTRAINT widget_sessions_business_conversation_fkey
    FOREIGN KEY (business_id, conversation_id) REFERENCES conversations (business_id, id) ON DELETE CASCADE
);
CREATE INDEX widget_sessions_expires_at_idx ON widget_sessions (expires_at);

-- Staff invitations (see db/migrations/002_user_invitations.sql).
CREATE TABLE user_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin', 'agent')),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  invited_by_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  CHECK (expires_at > created_at),
  CONSTRAINT user_invitations_business_inviter_fkey
    FOREIGN KEY (business_id, invited_by_user_id) REFERENCES users (business_id, id) ON DELETE SET NULL (invited_by_user_id)
);
-- At most one open invitation per email in a business. Re-inviting replaces the open one.
CREATE UNIQUE INDEX user_invitations_open_email_idx
  ON user_invitations (business_id, email)
  WHERE accepted_at IS NULL;

-- Background job queue, used as a transactional outbox (see db/migrations/007_job_queue.sql for each column).
-- business_id is NULL only for platform jobs that belong to no business.
CREATE TABLE jobs (
  id bigserial PRIMARY KEY,
  business_id uuid REFERENCES businesses (id) ON DELETE CASCADE,
  queue_name text NOT NULL CHECK (queue_name ~ '^[a-z][a-z0-9_]*$'),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled', 'superseded')),
  priority smallint NOT NULL DEFAULT 100,
  run_at timestamptz NOT NULL DEFAULT now(),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  maximum_attempt_count integer NOT NULL DEFAULT 5 CHECK (maximum_attempt_count >= 1),
  locked_by text,
  locked_until timestamptz,
  lease_token uuid,
  dedupe_key text,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CONSTRAINT jobs_lease_only_while_running CHECK (
    (status = 'running') = (locked_by IS NOT NULL AND locked_until IS NOT NULL AND lease_token IS NOT NULL)
  )
);
CREATE INDEX jobs_ready_idx ON jobs (queue_name, priority, run_at) WHERE status = 'queued';
CREATE INDEX jobs_running_locked_until_idx ON jobs (locked_until) WHERE status = 'running';
CREATE INDEX jobs_running_business_idx ON jobs (queue_name, business_id) WHERE status = 'running';
CREATE INDEX jobs_finished_at_idx ON jobs (finished_at) WHERE finished_at IS NOT NULL;
CREATE UNIQUE INDEX jobs_active_dedupe_key ON jobs (queue_name, business_id, dedupe_key) NULLS NOT DISTINCT
  WHERE status IN ('queued', 'running') AND dedupe_key IS NOT NULL;

-- Read-only role and request log for the Zenvyro MCP server (migrations 012 and 013, issues #116 and #123).
-- ip_hash is a keyed hash of the caller's IP, never the IP itself.
-- The role is NOLOGIN: set its password by hand, see db/migrations/012_mcp_readonly_role.sql.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'zenvyro_mcp') THEN
    CREATE ROLE zenvyro_mcp NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;

CREATE TABLE mcp_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_at timestamptz NOT NULL DEFAULT now(),
  tool text NOT NULL,
  query text NOT NULL,
  ip_hash text NOT NULL,
  result_count integer NOT NULL CHECK (result_count >= 0)
);
CREATE INDEX mcp_requests_requested_at_idx ON mcp_requests (requested_at);

GRANT USAGE ON SCHEMA public TO zenvyro_mcp;
GRANT SELECT ON businesses, business_config_versions TO zenvyro_mcp;
GRANT INSERT ON mcp_requests TO zenvyro_mcp;

-- Live events too long for NOTIFY, kept for 30 seconds (see db/migrations/028_realtime_attachments.sql).
CREATE TABLE socket_io_attachments (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  payload bytea NOT NULL
);
CREATE INDEX socket_io_attachments_created_at_idx ON socket_io_attachments (created_at);

-- The role the API and the worker connect as (migration 026, issue #168): rows only, no changes to the schema.
-- NOLOGIN until db/migrate.sh, or you by hand, gives it a password.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'zenvyro_app') THEN
    CREATE ROLE zenvyro_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;
GRANT USAGE ON SCHEMA public TO zenvyro_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO zenvyro_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO zenvyro_app;
REVOKE ALL ON mcp_requests FROM zenvyro_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO zenvyro_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO zenvyro_app;
