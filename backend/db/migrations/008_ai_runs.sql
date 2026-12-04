-- AI run audit and usage (#38). ai_runs replaces ai_events, which no code ever used.
-- One row per provider call, written for a success and for a failure. It answers "why did the AI say that
-- on 3 March?" (prompt_version, config_version_id, retrieved_article_ids, payloads) and "how many tokens did
-- this business use this month?" (token counts, one SQL query over the (business_id, created_at) index).
--   config_version_id   the business AI configuration snapshot used. No foreign key yet: the versioned
--                       configuration table arrives with #40, which adds the key.
--   request_payload / response_payload
--                       hold personal data, so the retention job (#56) empties them after the retention
--                       window and stamps payloads_purged_at. The row and its counts stay.
--   conversation_id     nullable: a run can exist before or without a conversation.

DROP TABLE ai_events;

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
  CONSTRAINT ai_runs_error_code_matches_status
    CHECK ((status = 'failed') = (error_code IS NOT NULL))
);
CREATE INDEX ai_runs_business_created_at_idx ON ai_runs (business_id, created_at);
CREATE INDEX ai_runs_conversation_idx ON ai_runs (business_id, conversation_id, created_at);
