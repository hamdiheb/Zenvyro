// SQL for the conversations table. The executor is either the pool or a transaction client.
// Every query filters by business_id so one business can never read another business's rows.
import { buildContainsPattern, buildWordPrefixQuery } from '../utils/conversationSearch.js'

// sort_value is the last_message_at as Postgres text. It becomes the pagination cursor.
// The newest message is joined for the inbox preview (cut to LAST_MESSAGE_PREVIEW_LENGTH characters);
// messages_business_conversation_newest_idx makes that one index lookup per conversation.
const LAST_MESSAGE_PREVIEW_LENGTH = 200
const SELECT_CONVERSATION_WITH_CUSTOMER = `
  SELECT conversations.id,
         conversations.business_id,
         conversations.customer_id,
         customers.name AS customer_name,
         customers.email AS customer_email,
         conversations.channel,
         conversations.mode,
         conversations.status,
         conversations.assigned_agent_id,
         conversations.team_id,
         conversations.last_message_at,
         conversations.resolved_at,
         conversations.escalated_at,
         conversations.escalation_reason,
         conversations.mode_changed_at,
         conversations.category,
         conversations.sentiment,
         conversations.handoff_summary,
         conversations.handoff_summary_at,
         conversations.csat_score,
         conversations.csat_comment,
         conversations.csat_rated_at,
         conversations.is_customer_verified,
         conversations.language,
         customers.external_id AS customer_external_id,
         customers.blocked_at AS customer_blocked_at,
         conversations.created_at,
         conversations.updated_at,
         conversations.last_message_at::text AS sort_value,
         conversations.origin_detection_status,
         conversations.origin_country_code,
         conversations.origin_country_name,
         conversations.origin_region,
         conversations.origin_flag_image_url,
         conversations.origin_languages,
         conversations.origin_currencies,
         conversations.origin_detected_at,
         COALESCE(
           (SELECT json_agg(json_build_object('id', labels.id, 'name', labels.name, 'colorHex', labels.color_hex)
                            ORDER BY labels.name)
            FROM conversation_labels
            JOIN labels ON labels.id = conversation_labels.label_id
              AND labels.business_id = conversation_labels.business_id
            WHERE conversation_labels.conversation_id = conversations.id
              AND conversation_labels.business_id = conversations.business_id),
           '[]'::json
         ) AS labels,
         left(last_message.body, ${LAST_MESSAGE_PREVIEW_LENGTH}) AS last_message_preview,
         last_message.sender_type AS last_message_sender_type,
         last_message.created_at AS last_message_created_at
  FROM conversations
  JOIN customers ON customers.id = conversations.customer_id
    AND customers.business_id = conversations.business_id
  LEFT JOIN LATERAL (
    SELECT messages.body, messages.sender_type, messages.created_at
    FROM messages
    WHERE messages.business_id = conversations.business_id AND messages.conversation_id = conversations.id
    ORDER BY messages.created_at DESC, messages.id DESC
    LIMIT 1
  ) AS last_message ON true`

// A new conversation starts in the business's default mode (business_ai_settings, #40). A business that has
// not saved settings yet starts in human mode, as before.
export async function insertConversation(databaseExecutor, { businessId, customerId, isCustomerVerified = false, language = null }) {
  const result = await databaseExecutor.query(
    `INSERT INTO conversations (business_id, customer_id, mode, last_message_at, is_customer_verified, language)
     VALUES ($1, $2, COALESCE((SELECT default_mode FROM business_ai_settings WHERE business_id = $1), 'human'), now(), $3, $4)
     RETURNING id, mode`,
    [businessId, customerId, isCustomerVerified, language],
  )
  return result.rows[0]
}

export async function findConversationForBusiness(databaseExecutor, { businessId, conversationId }) {
  const result = await databaseExecutor.query(
    `${SELECT_CONVERSATION_WITH_CUSTOMER}
     WHERE conversations.id = $1 AND conversations.business_id = $2`,
    [conversationId, businessId],
  )
  return result.rows[0] ?? null
}

// Locks the row until the transaction ends, so two agents cannot change the same conversation at once.
// Returns the fields the write rules check under the lock (status, mode, assignee, team).
export async function lockConversationForBusiness(databaseExecutor, { businessId, conversationId }) {
  const result = await databaseExecutor.query(
    `SELECT id, status, mode, assigned_agent_id, team_id, language
     FROM conversations
     WHERE id = $1 AND business_id = $2
     FOR UPDATE`,
    [conversationId, businessId],
  )
  return result.rows[0] ?? null
}

// Returns up to fetchCount rows, newest activity first. Filters are added only when given.
// search: the customer's name, email or country contains it, or a message has all its words (#223).
// activeFrom, activeTo: when the last message was written, activeTo not included.
export async function findConversationsPageForBusiness(
  databaseExecutor,
  {
    businessId,
    staffUserId,
    view,
    status,
    mode,
    customerId,
    search,
    labelId,
    assignedAgentId,
    teamId,
    activeFrom,
    activeTo,
    cursor,
    fetchCount,
  },
) {
  const parameters = [businessId]
  const conditions = ['conversations.business_id = $1']
  const addParameter = (value) => {
    parameters.push(value)
    return `$${parameters.length}`
  }

  if (view === 'mine') {
    conditions.push(`conversations.assigned_agent_id = ${addParameter(staffUserId)}`)
  }
  if (view === 'unassigned') {
    conditions.push('conversations.assigned_agent_id IS NULL')
  }
  if (status) {
    conditions.push(`conversations.status = ${addParameter(status)}`)
  }
  if (mode) {
    conditions.push(`conversations.mode = ${addParameter(mode)}`)
  }
  if (customerId) {
    conditions.push(`conversations.customer_id = ${addParameter(customerId)}`)
  }
  if (assignedAgentId) {
    conditions.push(`conversations.assigned_agent_id = ${addParameter(assignedAgentId)}`)
  }
  if (teamId) {
    conditions.push(`conversations.team_id = ${addParameter(teamId)}`)
  }
  if (labelId) {
    conditions.push(
      `EXISTS (SELECT 1 FROM conversation_labels
               WHERE conversation_labels.business_id = $1
                 AND conversation_labels.conversation_id = conversations.id
                 AND conversation_labels.label_id = ${addParameter(labelId)})`,
    )
  }
  if (activeFrom) {
    conditions.push(`conversations.last_message_at >= ${addParameter(activeFrom)}`)
  }
  if (activeTo) {
    conditions.push(`conversations.last_message_at < ${addParameter(activeTo)}`)
  }
  if (search) {
    const containsPlaceholder = addParameter(buildContainsPattern(search))
    const wordsPlaceholder = addParameter(buildWordPrefixQuery(search))
    conditions.push(
      // Customers are looked up on their own: as a condition on the join, every customer would be compared with every
      // conversation.
      `(conversations.origin_country_name ILIKE ${containsPlaceholder}
        OR conversations.customer_id IN (
          SELECT matching_customers.id FROM customers AS matching_customers
          WHERE matching_customers.business_id = $1
            AND (matching_customers.name ILIKE ${containsPlaceholder} OR matching_customers.email ILIKE ${containsPlaceholder}))
        OR conversations.id IN (
          SELECT messages.conversation_id FROM messages
          WHERE messages.business_id = $1
            AND to_tsvector('simple', messages.body) @@ to_tsquery('simple', ${wordsPlaceholder})))`,
    )
  }
  if (cursor) {
    const sortValuePlaceholder = addParameter(cursor.sortValue)
    const idPlaceholder = addParameter(cursor.id)
    conditions.push(
      `(conversations.last_message_at, conversations.id) < (${sortValuePlaceholder}::timestamptz, ${idPlaceholder}::uuid)`,
    )
  }

  const limitPlaceholder = addParameter(fetchCount)
  const result = await databaseExecutor.query(
    `${SELECT_CONVERSATION_WITH_CUSTOMER}
     WHERE ${conditions.join(' AND ')}
     ORDER BY conversations.last_message_at DESC, conversations.id DESC
     LIMIT ${limitPlaceholder}`,
    parameters,
  )
  return result.rows
}

// Writes a conversation's new state. The caller (conversationStateService.js) has locked the row and checked
// the move against the state machine, and passes the full target: status, mode, assignee and team.
// The CASEs keep the timestamps in step, reading the old values (the right side of SET sees the row as it was):
//   resolved_at        set when it becomes resolved, cleared when it leaves resolved.
//   escalated_at, escalation_reason   set when it becomes escalated, kept afterwards as history.
//   mode_changed_at    set when the mode changes.
export async function updateConversationState(
  databaseExecutor,
  { businessId, conversationId, status, mode, assignedAgentId, teamId, escalationReason = null },
) {
  const result = await databaseExecutor.query(
    `UPDATE conversations
     SET status = $3,
         mode = $4,
         assigned_agent_id = $5,
         team_id = $7,
         resolved_at = CASE WHEN $3 = 'resolved' THEN COALESCE(resolved_at, now()) ELSE NULL END,
         escalated_at = CASE WHEN $3 = 'escalated' AND status <> 'escalated' THEN now() ELSE escalated_at END,
         escalation_reason = CASE
           WHEN $3 = 'escalated' AND status <> 'escalated' THEN $6::text
           ELSE escalation_reason
         END,
         mode_changed_at = CASE WHEN mode <> $4 THEN now() ELSE mode_changed_at END,
         updated_at = now()
     WHERE id = $1 AND business_id = $2`,
    [conversationId, businessId, status, mode, assignedAgentId, escalationReason, teamId],
  )
  return result.rowCount > 0
}

// The team and assignee of a conversation that was just created (#230).
export async function updateConversationRouting(databaseExecutor, { businessId, conversationId, teamId, assignedAgentId }) {
  await databaseExecutor.query(`UPDATE conversations SET team_id = $3, assigned_agent_id = $4 WHERE id = $1 AND business_id = $2`, [
    conversationId,
    businessId,
    teamId,
    assignedAgentId,
  ])
}

// Stores what the AI read in the customer's latest message (#212). isCategoryKept keeps a category that is already there.
// language: the two-letter code the AI read in the customer's message (#219), or null to keep what is known.
export async function updateConversationSignals(
  databaseExecutor,
  { businessId, conversationId, category, sentiment, isCategoryKept, language = null },
) {
  await databaseExecutor.query(
    `UPDATE conversations
     SET category = CASE WHEN $5 THEN COALESCE(category, $3) ELSE $3 END,
         sentiment = $4,
         language = COALESCE($6::text, language)
     WHERE id = $1 AND business_id = $2`,
    [conversationId, businessId, category, sentiment, isCategoryKept, language],
  )
}

// The note for the agent who takes over (#213). summary null removes the note of an earlier hand-over.
export async function updateHandoffSummary(databaseExecutor, { businessId, conversationId, summary }) {
  await databaseExecutor.query(
    `UPDATE conversations
     SET handoff_summary = $3::text, handoff_summary_at = CASE WHEN $3::text IS NULL THEN NULL ELSE now() END
     WHERE id = $1 AND business_id = $2`,
    [conversationId, businessId, summary],
  )
}

// Saves the visitor's rating, unless this resolution was rated already (#216). The caller has locked the row and checked
// that it is resolved. Returns whether it was saved.
export async function updateConversationRating(databaseExecutor, { businessId, conversationId, score, comment }) {
  const result = await databaseExecutor.query(
    `UPDATE conversations
     SET csat_score = $3, csat_comment = $4, csat_rated_at = now(), updated_at = now()
     WHERE id = $1 AND business_id = $2 AND (csat_rated_at IS NULL OR csat_rated_at < resolved_at)`,
    [conversationId, businessId, score, comment],
  )
  return result.rowCount > 0
}

// The average rating of the last days, to one decimal, and how many conversations it covers. NULL without ratings.
export async function findRatingSummary(databaseExecutor, { businessId, days }) {
  const result = await databaseExecutor.query(
    `SELECT round(avg(csat_score), 1)::float8 AS average_score, count(*)::int AS rating_count
     FROM conversations
     WHERE business_id = $1 AND csat_rated_at > now() - make_interval(days => $2)`,
    [businessId, days],
  )
  return result.rows[0]
}

// Stores the detected visitor origin on the conversation. Done once per conversation, when the chat starts.
export async function updateConversationOrigin(databaseExecutor, { businessId, conversationId, origin }) {
  await databaseExecutor.query(
    `UPDATE conversations
     SET origin_detection_status = $3,
         origin_country_code = $4,
         origin_country_name = $5,
         origin_region = $6,
         origin_flag_image_url = $7,
         origin_languages = $8::jsonb,
         origin_currencies = $9::jsonb,
         origin_detected_at = $10
     WHERE id = $1 AND business_id = $2`,
    [
      conversationId,
      businessId,
      origin.status,
      origin.countryCode,
      origin.countryName,
      origin.region,
      origin.flagImageUrl,
      JSON.stringify(origin.languages),
      JSON.stringify(origin.currencies),
      origin.detectedAt,
    ],
  )
}

export async function touchConversationLastMessageAt(databaseExecutor, { businessId, conversationId }) {
  await databaseExecutor.query(
    `UPDATE conversations
     SET last_message_at = now(), updated_at = now()
     WHERE id = $1 AND business_id = $2`,
    [conversationId, businessId],
  )
}

// A removed staff member's conversations go back to the unassigned queue (#175). Returns their ids.
export async function unassignConversationsFromUser(databaseExecutor, { businessId, userId }) {
  const result = await databaseExecutor.query(
    `UPDATE conversations
     SET assigned_agent_id = NULL, updated_at = now()
     WHERE business_id = $1 AND assigned_agent_id = $2
     RETURNING id`,
    [businessId, userId],
  )
  return result.rows.map((row) => row.id)
}

// AI-mode conversations whose customer is still waiting with nothing on the way (#176): not resolved, the
// newest message is the customer's and older than waitedMilliseconds, and no queued or running job of
// jobQueueName is about this conversation. Across all businesses: the Autopilot sweeper hands each one to a
// person. Oldest first, at most rowLimit rows.
export async function findUnansweredAiConversations(databaseExecutor, { waitedMilliseconds, jobQueueName, rowLimit }) {
  const result = await databaseExecutor.query(
    `SELECT conversations.business_id, conversations.id AS conversation_id, newest_message.id AS customer_message_id
     FROM conversations
     CROSS JOIN LATERAL (
       SELECT id, sender_type, created_at
       FROM messages
       WHERE messages.business_id = conversations.business_id AND messages.conversation_id = conversations.id
       ORDER BY created_at DESC, id DESC
       LIMIT 1
     ) AS newest_message
     WHERE conversations.mode = 'ai'
       AND conversations.status <> 'resolved'
       -- Cheap first cut: last_message_at moves with every message.
       AND conversations.last_message_at < now() - $1::double precision * interval '1 millisecond'
       AND newest_message.sender_type = 'customer'
       AND newest_message.created_at < now() - $1::double precision * interval '1 millisecond'
       AND NOT EXISTS (
         SELECT 1 FROM jobs
         WHERE jobs.queue_name = $2
           AND jobs.business_id = conversations.business_id
           AND jobs.status IN ('queued', 'running')
           AND jobs.payload ->> 'conversationId' = conversations.id::text
       )
     ORDER BY newest_message.created_at
     LIMIT $3`,
    [waitedMilliseconds, jobQueueName, rowLimit],
  )
  return result.rows
}

// One row per status that has conversations.
export async function countConversationsByStatus(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT status, count(*)::int AS conversation_count FROM conversations WHERE business_id = $1 GROUP BY status`,
    [businessId],
  )
  return result.rows
}

// Whether the conversation's customer was verified, with their id in the business's own system (#217).
export async function findConversationVerifiedIdentity(databaseExecutor, { businessId, conversationId }) {
  const result = await databaseExecutor.query(
    `SELECT conversations.is_customer_verified, customers.external_id
     FROM conversations
     JOIN customers ON customers.id = conversations.customer_id AND customers.business_id = conversations.business_id
     WHERE conversations.id = $1 AND conversations.business_id = $2`,
    [conversationId, businessId],
  )
  return result.rows[0] ?? null
}
