// SQL for the internal_notes table (#221): what staff write to each other about a conversation.
// Notes must never reach the customer or the AI. They have their own table, endpoints and realtime event, and only
// this file and the customer data export (dataRequestsRepository.js) may read them (tests/internalNotes.test.js).

const NOTE_COLUMNS_SQL = `notes.id, notes.conversation_id, notes.author_user_id, users.name AS author_name,
       notes.body, notes.created_at`

// Returns the new note, or undefined when the conversation does not exist in this business.
export async function insertInternalNote(databaseExecutor, { businessId, conversationId, authorUserId, body }) {
  const result = await databaseExecutor.query(
    `WITH notes AS (
       INSERT INTO internal_notes (business_id, conversation_id, author_user_id, body)
       SELECT business_id, id, $3, $4
       FROM conversations
       WHERE business_id = $1 AND id = $2
       RETURNING id, business_id, conversation_id, author_user_id, body, created_at
     )
     SELECT ${NOTE_COLUMNS_SQL}
     FROM notes
     LEFT JOIN users ON users.business_id = notes.business_id AND users.id = notes.author_user_id`,
    [businessId, conversationId, authorUserId, body],
  )
  return result.rows[0]
}

// Returns up to fetchCount rows, newest first. sort_value is created_at as Postgres text, used as the cursor.
export async function findInternalNotesPage(databaseExecutor, { businessId, conversationId, cursor, fetchCount }) {
  const parameters = [businessId, conversationId, fetchCount]
  let cursorCondition = ''
  if (cursor) {
    parameters.push(cursor.sortValue, cursor.id)
    cursorCondition = 'AND (notes.created_at, notes.id) < ($4::timestamptz, $5::uuid)'
  }
  const result = await databaseExecutor.query(
    `SELECT ${NOTE_COLUMNS_SQL}, notes.created_at::text AS sort_value
     FROM internal_notes AS notes
     LEFT JOIN users ON users.business_id = notes.business_id AND users.id = notes.author_user_id
     WHERE notes.business_id = $1 AND notes.conversation_id = $2
     ${cursorCondition}
     ORDER BY notes.created_at DESC, notes.id DESC
     LIMIT $3`,
    parameters,
  )
  return result.rows
}
