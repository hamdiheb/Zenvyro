// SQL for the analytics (#215). Every query is for one business and a range [from, until) of UTC days. Counts are exact:
// no sampling, no estimates. The executor is the pool.

export async function findDailyVolume(databaseExecutor, { businessId, from, until, dayCount }) {
  const result = await databaseExecutor.query(
    `SELECT to_char(days.day, 'YYYY-MM-DD') AS day,
            COALESCE(created.created_count, 0)::int AS created,
            COALESCE(resolved.resolved_count, 0)::int AS resolved
     FROM generate_series(0, $4::int - 1) AS series(offset_days)
     CROSS JOIN LATERAL (SELECT (($2::timestamptz AT TIME ZONE 'UTC')::date + series.offset_days) AS day) AS days
     LEFT JOIN (
       SELECT (created_at AT TIME ZONE 'UTC')::date AS day, count(*) AS created_count FROM conversations
       WHERE business_id = $1 AND created_at >= $2::timestamptz AND created_at < $3::timestamptz GROUP BY 1
     ) created ON created.day = days.day
     LEFT JOIN (
       SELECT (resolved_at AT TIME ZONE 'UTC')::date AS day, count(*) AS resolved_count FROM conversations
       WHERE business_id = $1 AND resolved_at >= $2::timestamptz AND resolved_at < $3::timestamptz GROUP BY 1
     ) resolved ON resolved.day = days.day
     ORDER BY days.day`,
    [businessId, from, until, dayCount],
  )
  return result.rows
}

// Conversations created in the range: time to the first reply of the AI or of a person (not the platform's own
// system messages), and time to resolution for those that are resolved. Seconds; median and 90th percentile.
export async function findResponseTimes(databaseExecutor, { businessId, from, until }) {
  const result = await databaseExecutor.query(
    `WITH ranged AS (
       SELECT conversations.id, conversations.created_at, conversations.resolved_at
       FROM conversations
       WHERE conversations.business_id = $1 AND conversations.created_at >= $2::timestamptz AND conversations.created_at < $3::timestamptz
     ), first_reply AS (
       SELECT ranged.id,
              EXTRACT(EPOCH FROM (
                min(reply.created_at) FILTER (WHERE reply.created_at > first_customer.created_at) - first_customer.created_at
              )) AS seconds
       FROM ranged
       JOIN LATERAL (
         SELECT min(created_at) AS created_at FROM messages
         WHERE messages.business_id = $1 AND messages.conversation_id = ranged.id AND messages.sender_type = 'customer'
       ) first_customer ON first_customer.created_at IS NOT NULL
       JOIN messages reply ON reply.business_id = $1 AND reply.conversation_id = ranged.id
                          AND reply.sender_type IN ('ai', 'agent')
       GROUP BY ranged.id, first_customer.created_at
     )
     SELECT
       (SELECT count(*) FROM first_reply WHERE seconds IS NOT NULL)::int AS first_reply_count,
       (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds) FROM first_reply) AS first_reply_median,
       (SELECT percentile_cont(0.9) WITHIN GROUP (ORDER BY seconds) FROM first_reply) AS first_reply_p90,
       (SELECT count(*) FROM ranged WHERE resolved_at IS NOT NULL)::int AS resolution_count,
       (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (resolved_at - created_at)))
          FROM ranged WHERE resolved_at IS NOT NULL) AS resolution_median,
       (SELECT percentile_cont(0.9) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (resolved_at - created_at)))
          FROM ranged WHERE resolved_at IS NOT NULL) AS resolution_p90`,
    [businessId, from, until],
  )
  return result.rows[0]
}

// Conversations resolved in the range, split by whether a person wrote anything in them.
export async function findResolvedByCounts(databaseExecutor, { businessId, from, until }) {
  const result = await databaseExecutor.query(
    `SELECT count(*) FILTER (WHERE has_person)::int AS with_person, count(*) FILTER (WHERE NOT has_person)::int AS ai_only
     FROM (
       SELECT EXISTS (
                SELECT 1 FROM messages WHERE messages.business_id = $1 AND messages.conversation_id = conversations.id
                  AND messages.sender_type = 'agent'
              ) AS has_person
       FROM conversations
       WHERE conversations.business_id = $1 AND conversations.resolved_at >= $2::timestamptz AND conversations.resolved_at < $3::timestamptz
     ) resolved`,
    [businessId, from, until],
  )
  return result.rows[0]
}

// Hand-overs in the range. A hand-over is an escalated event, or a mode change to a person that carries an escalation
// reason (the AI "switch to human" action). code is the autopilot's code; staff hand-overs have none and old events
// have none either.
export async function findEscalationCounts(databaseExecutor, { businessId, from, until }) {
  const result = await databaseExecutor.query(
    `SELECT CASE WHEN actor_type = 'ai' THEN COALESCE(details->>'escalationCode', 'unknown') ELSE 'staff' END AS code,
            count(*)::int AS total
     FROM conversation_events
     WHERE business_id = $1 AND created_at >= $2::timestamptz AND created_at < $3::timestamptz
       AND (event_type = 'escalated' OR (event_type = 'mode_changed' AND details ? 'escalationReason'))
     GROUP BY 1
     ORDER BY total DESC, code`,
    [businessId, from, until],
  )
  return result.rows
}

export async function findKeywordRuleHits(databaseExecutor, { businessId, from, until }) {
  const result = await databaseExecutor.query(
    `SELECT details->>'escalationKeyword' AS keyword, count(*)::int AS total
     FROM conversation_events
     WHERE business_id = $1 AND created_at >= $2::timestamptz AND created_at < $3::timestamptz AND details ? 'escalationKeyword'
     GROUP BY 1 ORDER BY total DESC, keyword LIMIT 20`,
    [businessId, from, until],
  )
  return result.rows
}

// Replies that followed a business rule. title is null when the rule was deleted since.
export async function findRuleUseCounts(databaseExecutor, { businessId, from, until }) {
  const result = await databaseExecutor.query(
    `SELECT used.rule_id, business_rules.title, count(*)::int AS total
     FROM (
       SELECT jsonb_array_elements_text(details->'ruleIds')::uuid AS rule_id
       FROM conversation_events
       WHERE business_id = $1 AND event_type = 'rule_used' AND created_at >= $2::timestamptz AND created_at < $3::timestamptz
     ) used
     LEFT JOIN business_rules ON business_rules.id = used.rule_id AND business_rules.business_id = $1
     GROUP BY used.rule_id, business_rules.title
     ORDER BY total DESC, business_rules.title LIMIT 20`,
    [businessId, from, until],
  )
  return result.rows
}

export async function countReviewBypasses(databaseExecutor, { businessId, from, until }) {
  const result = await databaseExecutor.query(
    `SELECT count(*)::int AS total FROM conversation_events
     WHERE business_id = $1 AND event_type = 'review_bypassed' AND created_at >= $2::timestamptz AND created_at < $3::timestamptz`,
    [businessId, from, until],
  )
  return result.rows[0].total
}

// Ratings given in the range (every rating is an event, a conversation rated twice counts twice).
export async function findRatingCounts(databaseExecutor, { businessId, from, until }) {
  const result = await databaseExecutor.query(
    `SELECT (details->>'score')::int AS score, count(*)::int AS total
     FROM conversation_events
     WHERE business_id = $1 AND event_type = 'csat_rated' AND created_at >= $2::timestamptz AND created_at < $3::timestamptz
     GROUP BY 1 ORDER BY 1`,
    [businessId, from, until],
  )
  return result.rows
}

// AI calls and tokens per day. The cost in dollars is what the platform pays and is not shown to the business.
export async function findDailyAiUsage(databaseExecutor, { businessId, from, until, dayCount }) {
  const result = await databaseExecutor.query(
    `SELECT to_char(days.day, 'YYYY-MM-DD') AS day, COALESCE(usage.calls, 0)::int AS calls, COALESCE(usage.failed, 0)::int AS failed,
            COALESCE(usage.input_tokens, 0)::bigint AS input_tokens, COALESCE(usage.output_tokens, 0)::bigint AS output_tokens
     FROM generate_series(0, $4::int - 1) AS series(offset_days)
     CROSS JOIN LATERAL (SELECT (($2::timestamptz AT TIME ZONE 'UTC')::date + series.offset_days) AS day) AS days
     LEFT JOIN (
       SELECT (created_at AT TIME ZONE 'UTC')::date AS day, count(*) AS calls, count(*) FILTER (WHERE status = 'failed') AS failed,
              sum(input_tokens) AS input_tokens, sum(output_tokens) AS output_tokens
       FROM ai_runs WHERE business_id = $1 AND created_at >= $2::timestamptz AND created_at < $3::timestamptz GROUP BY 1
     ) usage ON usage.day = days.day
     ORDER BY days.day`,
    [businessId, from, until, dayCount],
  )
  return result.rows
}
