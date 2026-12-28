import { requestJson } from './apiClient.js'

const TEAMS_BASE_PATH = '/api/teams'
const ROUTING_PATH = '/api/business/routing'

// Teams inside the workspace (#230). { teams: [{ id, name, memberIds }] }, for all staff.
export function listTeams() {
  return requestJson(TEAMS_BASE_PATH)
}

// Creating, changing and deleting: owners and admins only (403 for agents). 409 when the name is taken.
export function createTeam({ name, memberIds }) {
  return requestJson(TEAMS_BASE_PATH, { method: 'POST', body: { name, memberIds } })
}

export function updateTeam(teamId, { name, memberIds }) {
  return requestJson(`${TEAMS_BASE_PATH}/${teamId}`, { method: 'PATCH', body: { name, memberIds } })
}

// Its conversations stay, without a team.
export function deleteTeam(teamId) {
  return requestJson(`${TEAMS_BASE_PATH}/${teamId}`, { method: 'DELETE' })
}

// Automatic assignment. { routing: { autoAssign, defaultTeamId } }; defaultTeamId null means everyone. Owners and admins only.
export function getRouting() {
  return requestJson(ROUTING_PATH)
}

export function saveRouting({ autoAssign, defaultTeamId }) {
  return requestJson(ROUTING_PATH, { method: 'PUT', body: { autoAssign, defaultTeamId } })
}
