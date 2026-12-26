// SQL for the ai_runs table: one row per AI provider call, success or failure (#38).
// The executor is either the pool or a transaction client. Every query filters by business_id.

export async function insertAiRun(
  databaseExecutor,
  {
    businessId,
    conversationId = null,
    purpose,
    modelTier = null,
    status,
    provider,
    model,
    promptVersion,
    configVersionId = null,
    retrievedArticleIds = [],
    inputTokens = null,
    outputTokens = null,
    costInUsd = null,
    latencyInMilliseconds = null,
    attempts = 1,
    errorCode = null,
    requestPayload = null,
    responsePayload = null,
  },
) {
  const result = await databaseExecutor.query(
    `INSERT INTO ai_runs (
       business_id, conversation_id, purpose, status, provider, model, prompt_version, config_version_id,
       retrieved_article_ids, input_tokens, output_tokens, latency_in_milliseconds, attempts, error_code,
       request_payload, response_payload, model_tier, cost_usd
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
     RETURNING id`,
    [
      businessId,
      conversationId,
      purpose,
      status,
      provider,
      model,
      promptVersion,
      configVersionId,
      retrievedArticleIds,
      inputTokens,
      outputTokens,
      latencyInMilliseconds,
      attempts,
      errorCode,
      requestPayload,
      responsePayload,
      modelTier,
      costInUsd,
    ],
  )
  return result.rows[0].id
}

// Token usage per calendar month (UTC) for one business, newest month first. The business sees this, so cost_usd,
// which is what the platform pays, stays out.
export async function sumTokenUsagePerMonth(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT to_char(date_trunc('month', created_at AT TIME ZONE 'UTC'), 'YYYY-MM') AS month,
            COUNT(*)::int AS run_count,
            COALESCE(SUM(input_tokens), 0)::bigint AS input_tokens,
            COALESCE(SUM(output_tokens), 0)::bigint AS output_tokens
     FROM ai_runs
     WHERE business_id = $1
     GROUP BY 1
     ORDER BY 1 DESC`,
    [businessId],
  )
  return result.rows.map((row) => ({
    month: row.month,
    runCount: row.run_count,
    inputTokens: Number(row.input_tokens),
    outputTokens: Number(row.output_tokens),
  }))
}
