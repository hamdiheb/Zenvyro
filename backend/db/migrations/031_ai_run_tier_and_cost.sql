-- The business's model tier and the cost of each AI call (#214).
-- cost_usd is the amount the provider reports for the call, all attempts together. NULL means unknown: older rows,
-- a failed call, or a provider that reports no cost. Never read NULL as free.

ALTER TABLE ai_runs
  ADD COLUMN model_tier text
    CONSTRAINT ai_runs_model_tier_check CHECK (model_tier IN ('economy', 'standard', 'premium')),
  ADD COLUMN cost_usd numeric(14, 8)
    CONSTRAINT ai_runs_cost_usd_check CHECK (cost_usd >= 0);
