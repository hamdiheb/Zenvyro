-- Copilot drafts (#42): in Human Mode an agent's reply reaches the customer only after an AI review and the
-- agent's explicit approval. The server enforces it (invariants I-H1 to I-H7, review §7.1).
--
--   message_drafts           one agent's in-progress reply in one conversation. At most one active draft per
--                            agent per conversation. current_revision_id is the only revision that can be
--                            approved; lock_version is bumped on every change (optimistic concurrency).
--   message_draft_revisions  append-only. Each submitted text is a new row. Its review result is written
--                            once, then the row never changes again (trigger below).
--                            review_status: queued (waiting for the draft_review job), completed, failed
--                            (the AI review could not run: the agent may send it unreviewed, Q3), superseded
--                            (a newer revision replaced it before its review finished).
--   conversation_events      append-only audit of conversation commands. #42 writes draft_sent and
--                            review_bypassed; #43 adds mode, status and assignment events to the same table.
--   messages.source_draft_revision_id gets its foreign key: one approved revision, one message (I-H6).
--   message_verifications is dropped: it never held data and no code used it.

DROP TABLE message_verifications;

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
  event_type text NOT NULL CHECK (event_type ~ '^[a-z][a-z_]*$'),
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
