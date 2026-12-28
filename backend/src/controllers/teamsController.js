import { changeTeam, createTeam, getRouting, listTeams, removeTeam, saveRouting } from '../services/teamsService.js'

export async function getTeams(request, response) {
  response.status(200).json({ teams: await listTeams({ businessId: request.authenticatedUser.businessId }) })
}

export async function postTeam(request, response) {
  const team = await createTeam({ businessId: request.authenticatedUser.businessId, ...request.validatedBody })
  response.status(201).json({ team })
}

export async function patchTeam(request, response) {
  const team = await changeTeam({
    businessId: request.authenticatedUser.businessId,
    teamId: request.params.teamId,
    ...request.validatedBody,
  })
  response.status(200).json({ team })
}

export async function deleteTeam(request, response) {
  await removeTeam({ businessId: request.authenticatedUser.businessId, teamId: request.params.teamId })
  response.status(204).end()
}

export async function getRoutingSettings(request, response) {
  response.status(200).json({ routing: await getRouting({ businessId: request.authenticatedUser.businessId }) })
}

export async function putRoutingSettings(request, response) {
  const routing = await saveRouting({
    businessId: request.authenticatedUser.businessId,
    actorUserId: request.authenticatedUser.id,
    ...request.validatedBody,
  })
  response.status(200).json({ routing })
}
