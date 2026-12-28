import { z } from 'zod'
import { atLeastOneOf, requiredText, trueOrFalse, uuid } from './fields.js'

const TEAM_NAME_MAXIMUM_LENGTH = 60
const TEAM_MEMBERS_MAXIMUM_COUNT = 200
const MEMBERS_ERROR = `memberIds must be a list of up to ${TEAM_MEMBERS_MAXIMUM_COUNT} staff ids.`
const DEFAULT_TEAM_ERROR = 'defaultTeamId must be a team id or null.'

const name = requiredText('name', TEAM_NAME_MAXIMUM_LENGTH)
const memberIds = z
  .array(uuid(MEMBERS_ERROR), { error: MEMBERS_ERROR })
  .max(TEAM_MEMBERS_MAXIMUM_COUNT, { error: MEMBERS_ERROR })
  .transform((ids) => [...new Set(ids.map((id) => id.toLowerCase()))])

export const createTeamBody = z.object({ name, memberIds: memberIds.optional() })
export const updateTeamBody = atLeastOneOf({ name, memberIds }, 'Send name, memberIds, or both.')
// PUT /api/business/routing: both fields. defaultTeamId null means everyone.
export const routingBody = z.object({
  autoAssign: trueOrFalse('autoAssign must be true or false.'),
  defaultTeamId: z.union([z.null(), uuid(DEFAULT_TEAM_ERROR)], { error: DEFAULT_TEAM_ERROR }),
})
