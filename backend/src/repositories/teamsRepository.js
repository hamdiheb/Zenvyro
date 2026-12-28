// SQL for teams, team_members and routing_settings (#230). The executor is the pool or a transaction client.
// Every query filters by business_id, so teams never cross businesses.

const TEAM_WITH_MEMBERS_SQL = `
  SELECT teams.id, teams.name,
         COALESCE(
           (SELECT json_agg(users.id ORDER BY users.name, users.id)
            FROM team_members
            JOIN users ON users.id = team_members.user_id AND users.business_id = team_members.business_id
            WHERE team_members.business_id = teams.business_id AND team_members.team_id = teams.id
              AND users.deactivated_at IS NULL),
           '[]'::json
         ) AS member_ids
  FROM teams`

export async function findTeamsForBusiness(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(`${TEAM_WITH_MEMBERS_SQL} WHERE teams.business_id = $1 ORDER BY teams.name`, [businessId])
  return result.rows
}

export async function findTeamForBusiness(databaseExecutor, { businessId, teamId }) {
  const result = await databaseExecutor.query(`${TEAM_WITH_MEMBERS_SQL} WHERE teams.business_id = $1 AND teams.id = $2`, [businessId, teamId])
  return result.rows[0] ?? null
}

export async function insertTeam(databaseExecutor, { businessId, name }) {
  const result = await databaseExecutor.query(`INSERT INTO teams (business_id, name) VALUES ($1, $2) RETURNING id`, [businessId, name])
  return result.rows[0].id
}

// Locks the team too, so two changes of its members run one after the other. Returns whether it exists.
export async function updateTeamName(databaseExecutor, { businessId, teamId, name }) {
  const result = await databaseExecutor.query(
    `UPDATE teams SET name = COALESCE($3::text, name) WHERE business_id = $1 AND id = $2`,
    [businessId, teamId, name],
  )
  return result.rowCount > 0
}

// Its conversations stay, without a team (ON DELETE SET NULL). Returns whether it existed.
export async function deleteTeam(databaseExecutor, { businessId, teamId }) {
  const result = await databaseExecutor.query('DELETE FROM teams WHERE business_id = $1 AND id = $2', [businessId, teamId])
  return result.rowCount > 0
}

// Replaces the members of a team. Ids that are not active staff of the business are skipped: the caller compares the
// returned count with what it asked for.
export async function replaceTeamMembers(transactionClient, { businessId, teamId, memberIds }) {
  await transactionClient.query('DELETE FROM team_members WHERE business_id = $1 AND team_id = $2', [businessId, teamId])
  const result = await transactionClient.query(
    `INSERT INTO team_members (business_id, team_id, user_id)
     SELECT $1, $2, users.id FROM users
     WHERE users.business_id = $1 AND users.id = ANY ($3::uuid[]) AND users.deactivated_at IS NULL`,
    [businessId, teamId, memberIds],
  )
  return result.rowCount
}

export async function isTeamMember(databaseExecutor, { businessId, teamId, userId }) {
  const result = await databaseExecutor.query(
    'SELECT 1 FROM team_members WHERE business_id = $1 AND team_id = $2 AND user_id = $3',
    [businessId, teamId, userId],
  )
  return result.rowCount > 0
}

export async function findRoutingSettings(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query('SELECT auto_assign, default_team_id FROM routing_settings WHERE business_id = $1', [businessId])
  return result.rows[0] ?? null
}

// The settings while automatic assignment is on, or null. Locks them until the transaction ends, so two conversations
// that arrive at the same moment go to two people.
export async function lockActiveRouting(transactionClient, { businessId }) {
  const result = await transactionClient.query(
    'SELECT default_team_id FROM routing_settings WHERE business_id = $1 AND auto_assign FOR UPDATE',
    [businessId],
  )
  return result.rows[0] ?? null
}

export async function saveRoutingSettings(databaseExecutor, { businessId, autoAssign, defaultTeamId }) {
  const result = await databaseExecutor.query(
    `INSERT INTO routing_settings (business_id, auto_assign, default_team_id) VALUES ($1, $2, $3)
     ON CONFLICT (business_id) DO UPDATE
       SET auto_assign = EXCLUDED.auto_assign, default_team_id = EXCLUDED.default_team_id, updated_at = now()
     RETURNING auto_assign, default_team_id`,
    [businessId, autoAssign, defaultTeamId],
  )
  return result.rows[0]
}

// Takes the next person in turn and remembers it, or returns null. Only people who used the app in the last
// activeMinutes: a conversation must not wait for someone who is not there. teamId null means the whole business.
export async function takeNextAgent(transactionClient, { businessId, teamId, excludedUserId, activeMinutes }) {
  const result = await transactionClient.query(
    `UPDATE users
     SET last_auto_assigned_at = clock_timestamp()
     WHERE id = (
       SELECT candidates.id
       FROM users AS candidates
       WHERE candidates.business_id = $1 AND candidates.deactivated_at IS NULL
         AND candidates.id IS DISTINCT FROM $3::uuid
         AND ($2::uuid IS NULL OR EXISTS (
           SELECT 1 FROM team_members
           WHERE team_members.business_id = $1 AND team_members.team_id = $2 AND team_members.user_id = candidates.id))
         AND EXISTS (
           SELECT 1 FROM sessions
           WHERE sessions.user_id = candidates.id AND sessions.expires_at > now()
             AND sessions.last_seen_at > now() - make_interval(mins => $4))
       ORDER BY candidates.last_auto_assigned_at NULLS FIRST, candidates.created_at, candidates.id
       LIMIT 1
     )
     RETURNING id`,
    [businessId, teamId, excludedUserId, activeMinutes],
  )
  return result.rows[0]?.id ?? null
}
