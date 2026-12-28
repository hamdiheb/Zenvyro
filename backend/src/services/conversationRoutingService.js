import { insertConversationEvent } from '../repositories/conversationEventsRepository.js'
import { updateConversationRouting } from '../repositories/conversationsRepository.js'
import { lockActiveRouting, takeNextAgent } from '../repositories/teamsRepository.js'
import { HUMAN_MODE } from '../utils/conversationValues.js'

// Automatic assignment (#230). While a business has it on, a conversation that needs a person and has nobody goes to the
// next person of its team in turn, or of the default team, or of everyone when there is no team. Only someone who used
// the app in the last 30 minutes gets one. When nobody is there it stays unassigned, and everyone is told as before.
export const ROUTING_ACTIVE_MINUTES = 30

// The team and the person for a conversation without an assignee. assignedAgentId is null when nobody is there; the whole
// answer is null while automatic assignment is off.
export async function chooseAssignee(transactionClient, { businessId, teamId, excludedUserId = null }) {
  const routing = await lockActiveRouting(transactionClient, { businessId })
  if (!routing) {
    return null
  }
  const chosenTeamId = teamId ?? routing.default_team_id
  const assignedAgentId = await takeNextAgent(transactionClient, {
    businessId,
    teamId: chosenTeamId,
    excludedUserId,
    activeMinutes: ROUTING_ACTIVE_MINUTES,
  })
  return { teamId: chosenTeamId, assignedAgentId }
}

// The audit entry of an automatic assignment: made by the system, so nobody seems to have picked it up themselves.
export async function recordAutomaticAssignment(transactionClient, { businessId, conversationId, assignedAgentId }) {
  await insertConversationEvent(transactionClient, {
    businessId,
    conversationId,
    eventType: 'assigned',
    actorType: 'system',
    actorUserId: null,
    details: { previousAssigneeId: null, newAssigneeId: assignedAgentId, isAutomatic: true },
  })
}

// Call it in the transaction that created the conversation. In AI mode nobody is needed yet.
export async function routeNewConversation(transactionClient, { businessId, conversationId, mode }) {
  const choice = mode === HUMAN_MODE ? await chooseAssignee(transactionClient, { businessId, teamId: null }) : null
  if (!choice) {
    return
  }
  await updateConversationRouting(transactionClient, { businessId, conversationId, ...choice })
  if (choice.assignedAgentId) {
    await recordAutomaticAssignment(transactionClient, { businessId, conversationId, assignedAgentId: choice.assignedAgentId })
  }
}
