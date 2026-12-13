-- AI spend limits (#146).
-- Per-business overrides of the platform's default token budgets. NULL means "use the default"
-- (AI_BUSINESS_DAILY_TOKEN_LIMIT, AI_BUSINESS_MONTHLY_TOKEN_LIMIT). Set by the platform team, not by the business.
ALTER TABLE business_ai_settings
  ADD COLUMN daily_token_limit bigint CHECK (daily_token_limit > 0),
  ADD COLUMN monthly_token_limit bigint CHECK (monthly_token_limit > 0);

-- The platform-wide daily total reads ai_runs by time across all businesses.
CREATE INDEX ai_runs_created_at_idx ON ai_runs (created_at);
