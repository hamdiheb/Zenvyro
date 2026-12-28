import { createHash } from 'node:crypto'
import { pool } from '../src/db/databasePool.js'
import {
  prepareTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
  ownerPool,
} from './helpers/databaseTestHelper.js'

// The database itself must refuse any link between two businesses. These tests run raw SQL, so they
// check the constraints, not the application code that normally sits in front of them.
const FOREIGN_KEY_VIOLATION_CODE = '23503'

function fakeTokenHash(label) {
  return createHash('sha256').update(label).digest('hex')
}

// Creates one business with a row of every tenant table, so each test can link rows across two of them.
async function createTenant(name) {
  const businessResult = await pool.query(
    `INSERT INTO businesses (name, slug, widget_key) VALUES ($1, $2, $3) RETURNING id`,
    [name, `${name}-tenant`, `wk_${name}_tenant`],
  )
  const businessId = businessResult.rows[0].id

  const agentResult = await pool.query(
    `INSERT INTO users (business_id, name, email, password_hash, role)
     VALUES ($1, 'Agent', $2, 'placeholder-hash-not-for-login', 'agent') RETURNING id`,
    [businessId, `${name}-agent@tenant-test.invalid`],
  )
  const teamResult = await pool.query(
    `INSERT INTO teams (business_id, name) VALUES ($1, 'Support') RETURNING id`,
    [businessId],
  )
  const labelResult = await pool.query(
    `INSERT INTO labels (business_id, name) VALUES ($1, 'Urgent') RETURNING id`,
    [businessId],
  )
  const customerResult = await pool.query(
    `INSERT INTO customers (business_id, name) VALUES ($1, 'Buyer') RETURNING id`,
    [businessId],
  )
  const conversationResult = await pool.query(
    `INSERT INTO conversations (business_id, customer_id, last_message_at)
     VALUES ($1, $2, now()) RETURNING id`,
    [businessId, customerResult.rows[0].id],
  )
  const messageResult = await pool.query(
    `INSERT INTO messages (business_id, conversation_id, sender_type, body)
     VALUES ($1, $2, 'customer', 'Hello') RETURNING id`,
    [businessId, conversationResult.rows[0].id],
  )

  const draftResult = await pool.query(
    `INSERT INTO message_drafts (business_id, conversation_id, author_user_id) VALUES ($1, $2, $3) RETURNING id`,
    [businessId, conversationResult.rows[0].id, agentResult.rows[0].id],
  )
  const revisionResult = await pool.query(
    `INSERT INTO message_draft_revisions (business_id, draft_id, revision_number, input_body)
     VALUES ($1, $2, 1, 'Draft') RETURNING id`,
    [businessId, draftResult.rows[0].id],
  )

  return {
    businessId,
    draftId: draftResult.rows[0].id,
    revisionId: revisionResult.rows[0].id,
    agentId: agentResult.rows[0].id,
    teamId: teamResult.rows[0].id,
    labelId: labelResult.rows[0].id,
    customerId: customerResult.rows[0].id,
    conversationId: conversationResult.rows[0].id,
    messageId: messageResult.rows[0].id,
  }
}

// Each case puts a row of business `alpha` on a link to a row of business `beta`.
// `values` receives both tenants and returns the query parameters.
const CROSS_TENANT_CASES = [
  {
    name: 'conversation with a customer of another business',
    sql: `INSERT INTO conversations (business_id, customer_id) VALUES ($1, $2)`,
    values: (alpha, beta) => [alpha.businessId, beta.customerId],
  },
  {
    name: 'conversation assigned to an agent of another business',
    sql: `INSERT INTO conversations (business_id, customer_id, assigned_agent_id) VALUES ($1, $2, $3)`,
    values: (alpha, beta) => [alpha.businessId, alpha.customerId, beta.agentId],
  },
  {
    name: 'conversation in a team of another business',
    sql: `INSERT INTO conversations (business_id, customer_id, team_id) VALUES ($1, $2, $3)`,
    values: (alpha, beta) => [alpha.businessId, alpha.customerId, beta.teamId],
  },
  {
    name: 'conversation label from another business',
    sql: `INSERT INTO conversation_labels (business_id, conversation_id, label_id) VALUES ($1, $2, $3)`,
    values: (alpha, beta) => [alpha.businessId, alpha.conversationId, beta.labelId],
  },
  {
    name: 'message stamped with this business on a conversation of another business',
    sql: `INSERT INTO messages (business_id, conversation_id, sender_type, body) VALUES ($1, $2, 'agent', 'Hi')`,
    values: (alpha, beta) => [alpha.businessId, beta.conversationId],
  },
  {
    name: 'message stamped with another business on a conversation of this business',
    sql: `INSERT INTO messages (business_id, conversation_id, sender_type, body) VALUES ($1, $2, 'agent', 'Hi')`,
    values: (alpha, beta) => [beta.businessId, alpha.conversationId],
  },
  {
    name: 'internal note written by an agent of another business',
    sql: `INSERT INTO internal_notes (business_id, conversation_id, author_user_id, body) VALUES ($1, $2, $3, 'Note')`,
    values: (alpha, beta) => [alpha.businessId, alpha.conversationId, beta.agentId],
  },
  {
    name: 'message draft in a conversation of another business',
    sql: `INSERT INTO message_drafts (business_id, conversation_id, author_user_id) VALUES ($1, $2, $3)`,
    values: (alpha, beta) => [alpha.businessId, beta.conversationId, alpha.agentId],
  },
  {
    name: 'message draft written by an agent of another business',
    sql: `INSERT INTO message_drafts (business_id, conversation_id, author_user_id) VALUES ($1, $2, $3)`,
    values: (alpha, beta) => [alpha.businessId, alpha.conversationId, beta.agentId],
  },
  {
    name: 'draft revision of a draft of another business',
    sql: `INSERT INTO message_draft_revisions (business_id, draft_id, revision_number, input_body)
          VALUES ($1, $2, 2, 'Draft')`,
    values: (alpha, beta) => [alpha.businessId, beta.draftId],
  },
  {
    name: 'draft whose current revision belongs to another business',
    sql: `UPDATE message_drafts SET current_revision_id = $2 WHERE id = $1`,
    values: (alpha, beta) => [alpha.draftId, beta.revisionId],
  },
  {
    name: 'message sent from a draft revision of another business',
    sql: `INSERT INTO messages (business_id, conversation_id, sender_type, body, source_draft_revision_id)
          VALUES ($1, $2, 'agent', 'Hi', $3)`,
    values: (alpha, beta) => [alpha.businessId, alpha.conversationId, beta.revisionId],
  },
  {
    name: 'conversation event on a conversation of another business',
    sql: `INSERT INTO conversation_events (business_id, conversation_id, event_type, actor_type)
          VALUES ($1, $2, 'draft_sent', 'agent')`,
    values: (alpha, beta) => [alpha.businessId, beta.conversationId],
  },
  {
    name: 'message sent by a customer of another business',
    sql: `INSERT INTO messages (business_id, conversation_id, sender_type, sender_customer_id, body)
          VALUES ($1, $2, 'customer', $3, 'Hi')`,
    values: (alpha, beta) => [alpha.businessId, alpha.conversationId, beta.customerId],
  },
  {
    name: 'message sent by an agent of another business',
    sql: `INSERT INTO messages (business_id, conversation_id, sender_type, sender_user_id, body)
          VALUES ($1, $2, 'agent', $3, 'Hi')`,
    values: (alpha, beta) => [alpha.businessId, alpha.conversationId, beta.agentId],
  },
  {
    name: 'AI run on a conversation of another business',
    sql: `INSERT INTO ai_runs (business_id, conversation_id, purpose, status, provider, model, prompt_version)
          VALUES ($1, $2, 'autopilot_reply', 'succeeded', 'test-provider', 'test-model', 'v1')`,
    values: (alpha, beta) => [alpha.businessId, beta.conversationId],
  },
  {
    name: 'widget session with a customer of another business',
    sql: `INSERT INTO widget_sessions (business_id, customer_id, conversation_id, token_hash, expires_at)
          VALUES ($1, $2, $3, $4, now() + interval '1 hour')`,
    values: (alpha, beta) => [alpha.businessId, beta.customerId, alpha.conversationId, fakeTokenHash('widget')],
  },
  {
    name: 'staff invitation invited by an agent of another business',
    sql: `INSERT INTO user_invitations (business_id, email, role, token_hash, invited_by_user_id, expires_at)
          VALUES ($1, 'invitee@tenant-test.invalid', 'agent', $2, $3, now() + interval '1 day')`,
    values: (alpha, beta) => [alpha.businessId, fakeTokenHash('invitation'), beta.agentId],
  },
]

describe('tenant isolation in the database', () => {
  let alpha
  let beta

  beforeAll(async () => {
    await prepareTestDatabase()
  })

  beforeEach(async () => {
    await clearTestDatabase()
    alpha = await createTenant('alpha')
    beta = await createTenant('beta')
  })

  afterAll(async () => {
    await closeTestDatabase()
  })

  describe('rejects links that cross businesses', () => {
    it.each(CROSS_TENANT_CASES.map((testCase) => [testCase.name, testCase]))('rejects %s', async (_name, testCase) => {
      await expect(pool.query(testCase.sql, testCase.values(alpha, beta))).rejects.toMatchObject({
        code: FOREIGN_KEY_VIOLATION_CODE,
      })
    })
  })

  describe('accepts links inside one business', () => {
    it('accepts a conversation with its own customer, agent, team and label', async () => {
      const conversationResult = await pool.query(
        `INSERT INTO conversations (business_id, customer_id, assigned_agent_id, team_id)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [alpha.businessId, alpha.customerId, alpha.agentId, alpha.teamId],
      )
      const conversationId = conversationResult.rows[0].id

      const labelLinkResult = await pool.query(
        `INSERT INTO conversation_labels (business_id, conversation_id, label_id) VALUES ($1, $2, $3)`,
        [alpha.businessId, conversationId, alpha.labelId],
      )
      expect(labelLinkResult.rowCount).toBe(1)
    })
  })

  describe('delete behaviour', () => {
    it('unassigns a conversation when its agent is deleted, and keeps the business', async () => {
      await pool.query(`UPDATE conversations SET assigned_agent_id = $1 WHERE id = $2`, [
        alpha.agentId,
        alpha.conversationId,
      ])

      await pool.query(`DELETE FROM users WHERE id = $1`, [alpha.agentId])

      const result = await pool.query(
        `SELECT business_id, assigned_agent_id FROM conversations WHERE id = $1`,
        [alpha.conversationId],
      )
      expect(result.rows[0]).toEqual({ business_id: alpha.businessId, assigned_agent_id: null })
    })

    it('removes only the label links when a label is deleted', async () => {
      await pool.query(
        `INSERT INTO conversation_labels (business_id, conversation_id, label_id) VALUES ($1, $2, $3)`,
        [alpha.businessId, alpha.conversationId, alpha.labelId],
      )

      await pool.query(`DELETE FROM labels WHERE id = $1`, [alpha.labelId])

      const linkResult = await pool.query(`SELECT count(*)::int AS link_count FROM conversation_labels`)
      expect(linkResult.rows[0].link_count).toBe(0)
      const conversationResult = await pool.query(`SELECT id FROM conversations WHERE id = $1`, [
        alpha.conversationId,
      ])
      expect(conversationResult.rowCount).toBe(1)
    })
  })

  describe('schema rules for every table', () => {
    // Tables with no business_id on purpose: the root table, the login sessions (reached through
    // their user), the MCP request log (no business data), the migration log and long live events, which only the
    // Socket.IO adapter reads and which are deleted after 30 seconds (#179).
    const TABLES_WITHOUT_BUSINESS_ID = ['businesses', 'mcp_requests', 'rate_limit_counters', 'schema_migrations', 'sessions', 'socket_io_attachments']

    it('gives every other table a business_id column', async () => {
      const result = await ownerPool.query(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
           AND table_name NOT IN (
             SELECT table_name FROM information_schema.columns
             WHERE table_schema = 'public' AND column_name = 'business_id'
           )`,
      )
      expect(result.rows.map((row) => row.table_name).sort()).toEqual([...TABLES_WITHOUT_BUSINESS_ID].sort())
    })

    // Tables where business_id may be NULL on purpose: jobs, whose platform jobs (for example cleanup)
    // belong to no business. A job never links to another tenant table, only to businesses.
    const TABLES_WITH_OPTIONAL_BUSINESS_ID = ['jobs']

    it('makes business_id NOT NULL on every other table that has it', async () => {
      const result = await ownerPool.query(
        `SELECT table_name FROM information_schema.columns
         WHERE table_schema = 'public' AND column_name = 'business_id' AND is_nullable = 'YES'`,
      )
      expect(result.rows.map((row) => row.table_name).sort()).toEqual([...TABLES_WITH_OPTIONAL_BUSINESS_ID].sort())
    })

    it('makes every foreign key from a tenant table include business_id on both sides', async () => {
      const tenantTablesResult = await ownerPool.query(
        `SELECT table_name FROM information_schema.columns
         WHERE table_schema = 'public' AND column_name = 'business_id'`,
      )
      const tenantTables = new Set(tenantTablesResult.rows.map((row) => row.table_name))

      const foreignKeysResult = await ownerPool.query(
        `SELECT con.conrelid::regclass::text AS child_table,
                con.confrelid::regclass::text AS parent_table,
                con.conname,
                ARRAY(SELECT a.attname::text FROM pg_attribute a
                      WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) AS child_columns,
                ARRAY(SELECT a.attname::text FROM pg_attribute a
                      WHERE a.attrelid = con.confrelid AND a.attnum = ANY(con.confkey)) AS parent_columns
         FROM pg_constraint con
         WHERE con.contype = 'f' AND con.connamespace = 'public'::regnamespace`,
      )

      // A foreign key to the root table businesses is the only single-column reference allowed.
      const violations = foreignKeysResult.rows.filter(
        (row) =>
          tenantTables.has(row.child_table) &&
          row.parent_table !== 'businesses' &&
          !(row.child_columns.includes('business_id') && row.parent_columns.includes('business_id')),
      )
      expect(violations.map((row) => `${row.child_table}.${row.conname}`)).toEqual([])
    })
  })
})
