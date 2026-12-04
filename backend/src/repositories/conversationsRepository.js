// SQL for the conversations table. The executor is either the pool or a transaction client.
// Every query filters by business_id so one business can never read another business's rows.

// sort_value is the last_message_at as Postgres text. It becomes the pagination cursor.
// The newest message is joined for the inbox preview (cut to LAST_MESSAGE_PREVIEW_LENGTH characters);
// messages_conversation_created_idx makes that one index lookup per conversation.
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
         conversations.last_message_at,
         conversations.resolved_at,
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
    WHERE messages.conversation_id = conversations.id
    ORDER BY messages.created_at DESC, messages.id DESC
    LIMIT 1
  ) AS last_message ON true`

// A new conversation starts in the business's default mode (business_ai_settings, #40). A business that has
// not saved settings yet starts in human mode, as before.
export async function insertConversation(databaseExecutor, { businessId, customerId }) {
  const result = await databaseExecutor.query(
    `INSERT INTO conversations (business_id, customer_id, mode, last_message_at)
     VALUES ($1, $2, COALESCE((SELECT default_mode FROM business_ai_settings WHERE business_id = $1), 'human'), now())
     RETURNING id`,
    [businessId, customerId],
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
// Returns the fields the write rules check under the lock (status, mode, assignee).
export async function lockConversationForBusiness(databaseExecutor, { businessId, conversationId }) {
  const result = await databaseExecutor.query(
    `SELECT id, status, mode, assigned_agent_id
     FROM conversations
     WHERE id = $1 AND business_id = $2
     FOR UPDATE`,
    [conversationId, businessId],
  )
  return result.rows[0] ?? null
}

// Returns up to fetchCount rows, newest activity first. Filters are added only when given.
export async function findConversationsPageForBusiness(
  databaseExecutor,
  { businessId, staffUserId, view, status, mode, customerId, cursor, fetchCount },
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

// Returns true when a row was changed. The CASE keeps resolved_at in step with the status.
// Reopening a resolved conversation without an explicit mode puts it back in the business's default mode (#40).
// assignedAgentId is only changed when hasAssignedAgentChange is true, so null can mean "unassign".
export async function updateConversationStatusAndMode(
  databaseExecutor,
  { businessId, conversationId, status, mode, hasAssignedAgentChange = false, assignedAgentId = null },
) {
  const result = await databaseExecutor.query(
    `UPDATE conversations
     SET status = COALESCE($3::text, status),
         mode = COALESCE(
           $4::text,
           CASE WHEN status = 'resolved' AND $3::text IS NOT NULL AND $3::text <> 'resolved'
                THEN COALESCE((SELECT default_mode FROM business_ai_settings WHERE business_id = $2), 'human')
           END,
           mode
         ),
         resolved_at = CASE
           WHEN $3::text IS NULL THEN resolved_at
           WHEN $3::text = 'resolved' THEN COALESCE(resolved_at, now())
           ELSE NULL
         END,
         assigned_agent_id = CASE WHEN $5::boolean THEN $6::uuid ELSE assigned_agent_id END,
         updated_at = now()
     WHERE id = $1 AND business_id = $2`,
    [conversationId, businessId, status ?? null, mode ?? null, hasAssignedAgentChange, assignedAgentId],
  )
  return result.rowCount > 0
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

// Assigns an unassigned conversation. Returns false when it already had an assignee (nothing is changed).
export async function assignUnassignedConversation(databaseExecutor, { businessId, conversationId, agentUserId }) {
  const result = await databaseExecutor.query(
    `UPDATE conversations
     SET assigned_agent_id = $3, updated_at = now()
     WHERE id = $1 AND business_id = $2 AND assigned_agent_id IS NULL`,
    [conversationId, businessId, agentUserId],
  )
  return result.rowCount > 0
}
