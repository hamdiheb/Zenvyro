import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { ConflictError, NotFoundError, ValidationError } from '../shared/errors.js'
import {
  deleteTeam,
  findRoutingSettings,
  findTeamForBusiness,
  findTeamsForBusiness,
  insertTeam,
  replaceTeamMembers,
  saveRoutingSettings,
  updateTeamName,
} from '../repositories/teamsRepository.js'
import { recordAuditEvent } from './auditLogService.js'
import { UNIQUE_VIOLATION_CODE } from '../db/databaseErrors.js'

// Teams of staff members and the automatic assignment settings (#230).
const TEAM_NOT_FOUND_MESSAGE = 'Team not found.'
const TEAM_NAME_TAKEN_MESSAGE = 'A team with this name already exists.'
const UNKNOWN_MEMBER_MESSAGE = 'Every member must be a staff member of this business.'
const UNKNOWN_TEAM_MESSAGE = 'defaultTeamId must be a team of this business.'
const TEAM_NAME_CONSTRAINT_NAME = 'teams_business_id_name_key'

const toPublicTeam = (row) => ({ id: row.id, name: row.name, memberIds: row.member_ids })
const toPublicRouting = (row) => ({ autoAssign: row?.auto_assign ?? false, defaultTeamId: row?.default_team_id ?? null })

export async function listTeams({ businessId }) {
  return (await findTeamsForBusiness(pool, { businessId })).map(toPublicTeam)
}

// Runs the write, sets the members when given, and returns the team as saved.
async function saveTeam({ businessId, memberIds }, writeTeam) {
  try {
    return await runInTransaction(async (client) => {
      const teamId = await writeTeam(client)
      if (memberIds !== undefined && (await replaceTeamMembers(client, { businessId, teamId, memberIds })) !== memberIds.length) {
        throw new ValidationError(UNKNOWN_MEMBER_MESSAGE)
      }
      return toPublicTeam(await findTeamForBusiness(client, { businessId, teamId }))
    })
  } catch (error) {
    if (error.code === UNIQUE_VIOLATION_CODE && error.constraint === TEAM_NAME_CONSTRAINT_NAME) {
      throw new ConflictError(TEAM_NAME_TAKEN_MESSAGE)
    }
    throw error
  }
}

export async function createTeam({ businessId, name, memberIds }) {
  return saveTeam({ businessId, memberIds }, (client) => insertTeam(client, { businessId, name }))
}

export async function changeTeam({ businessId, teamId, name = null, memberIds }) {
  return saveTeam({ businessId, memberIds }, async (client) => {
    if (!(await updateTeamName(client, { businessId, teamId, name }))) {
      throw new NotFoundError(TEAM_NOT_FOUND_MESSAGE)
    }
    return teamId
  })
}

export async function removeTeam({ businessId, teamId }) {
  if (!(await deleteTeam(pool, { businessId, teamId }))) {
    throw new NotFoundError(TEAM_NOT_FOUND_MESSAGE)
  }
}

export async function getRouting({ businessId }) {
  return toPublicRouting(await findRoutingSettings(pool, { businessId }))
}

export async function saveRouting({ businessId, actorUserId, autoAssign, defaultTeamId }) {
  return runInTransaction(async (client) => {
    if (defaultTeamId && !(await findTeamForBusiness(client, { businessId, teamId: defaultTeamId }))) {
      throw new ValidationError(UNKNOWN_TEAM_MESSAGE)
    }
    const row = await saveRoutingSettings(client, { businessId, autoAssign, defaultTeamId })
    await recordAuditEvent(client, { businessId, actorUserId, action: 'business.routing_changed', targetType: 'business', targetId: businessId })
    return toPublicRouting(row)
  })
}
