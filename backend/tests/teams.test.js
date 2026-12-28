import request from 'supertest'
import { pool } from '../src/db/databasePool.js'
import { claimEscalationEmailRecipients } from '../src/repositories/escalationEmailsRepository.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff, insertStaffMemberWithSession } from './helpers/staffTestHelper.js'
import { app } from './helpers/testApp.js'
import { postVisitorMessage, startVisitorConversation } from './helpers/widgetTestHelper.js'

// Teams and automatic assignment (#230).

let shop
let widgetKey
let secondAgent

beforeAll(prepareTestDatabase)
beforeEach(async () => {
  await clearTestDatabase()
  shop = await createBusinessWithStaff('teams')
  secondAgent = await insertStaffMemberWithSession(shop.businessId, { role: 'agent', email: 'second-agent@teams.test' })
  await pool.query('UPDATE users SET email_verified_at = now()')
  await setActive([])
  widgetKey = (await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [shop.businessId])).rows[0].widget_key
})
afterAll(closeTestDatabase)

const send = (person, method, path, body) => request(app)[method](path).set('Cookie', person.cookieHeader).send(body)
const createTeam = async (name, members = []) =>
  (await send(shop.owner, 'post', '/api/teams', { name, memberIds: members.map((member) => member.userId) }).expect(201)).body.team
const setRouting = (autoAssign, defaultTeamId = null) =>
  send(shop.owner, 'put', '/api/business/routing', { autoAssign, defaultTeamId }).expect(200)
const patch = (person, conversationId, changes) => send(person, 'patch', `/api/conversations/${conversationId}`, changes)
const read = async (conversationId) => (await send(shop.owner, 'get', `/api/conversations/${conversationId}`).expect(200)).body.conversation
const readAssignee = async (conversationId) => (await read(conversationId)).assignedAgentId

// Only these people used the app lately. Requests of the test itself count too, so it runs just before what it is for.
async function setActive(people) {
  await pool.query("UPDATE sessions SET last_seen_at = now() - interval '2 hours'")
  await pool.query('UPDATE sessions SET last_seen_at = now() WHERE user_id = ANY ($1::uuid[])', [people.map((person) => person.userId)])
}

async function startChat() {
  const started = await startVisitorConversation(app, { widgetKey })
  return { ...started, id: started.conversation.id }
}

describe('teams', () => {
  it('are made, changed and deleted by managers, and read by everyone', async () => {
    const team = await createTeam('Sales', [shop.agent])
    expect(team).toEqual({ id: team.id, name: 'Sales', memberIds: [shop.agent.userId] })
    await send(shop.owner, 'post', '/api/teams', { name: 'Sales' }).expect(409)

    const changed = await send(shop.admin, 'patch', `/api/teams/${team.id}`, { memberIds: [secondAgent.userId, secondAgent.userId] }).expect(200)
    expect(changed.body.team).toEqual({ id: team.id, name: 'Sales', memberIds: [secondAgent.userId] })
    await send(shop.admin, 'patch', `/api/teams/${team.id}`, { name: 'Orders' }).expect(200)
    expect((await send(shop.agent, 'get', '/api/teams').expect(200)).body.teams).toEqual([{ id: team.id, name: 'Orders', memberIds: [secondAgent.userId] }])

    await send(shop.agent, 'post', '/api/teams', { name: 'Mine' }).expect(403)
    await send(shop.agent, 'patch', `/api/teams/${team.id}`, { name: 'Mine' }).expect(403)
    await send(shop.agent, 'delete', `/api/teams/${team.id}`).expect(403)
    await send(shop.owner, 'delete', `/api/teams/${team.id}`).expect(204)
    await send(shop.owner, 'delete', `/api/teams/${team.id}`).expect(404)
  })

  it('never mix businesses', async () => {
    const other = await createBusinessWithStaff('teams-other')
    const team = await createTeam('Sales')
    await send(other.owner, 'patch', `/api/teams/${team.id}`, { name: 'Taken' }).expect(404)
    await send(other.owner, 'put', '/api/business/routing', { autoAssign: true, defaultTeamId: team.id }).expect(400)
    await send(shop.owner, 'patch', `/api/teams/${team.id}`, { memberIds: [other.agent.userId] }).expect(400)
    const conversation = await startChat()
    const { body } = await send(other.owner, 'post', '/api/teams', { name: 'Theirs' }).expect(201)
    await patch(shop.owner, conversation.id, { teamId: body.team.id }).expect(400)
  })

  it.each([{}, { name: ' ' }, { name: 'x'.repeat(61) }, { name: 'Ok', memberIds: ['nope'] }, { name: 'Ok', memberIds: 'all' }])('refuses %j', async (body) => {
    await send(shop.owner, 'post', '/api/teams', body).expect(400)
  })

  it('move a conversation, take off an assignee of another team, and filter the inbox', async () => {
    const team = await createTeam('Sales', [secondAgent])
    const [first, second] = [await startChat(), await startChat()]
    await patch(shop.owner, first.id, { assignedAgentId: shop.agent.userId }).expect(200)
    await patch(secondAgent, first.id, { teamId: team.id }).expect(403)
    const moved = await patch(shop.agent, first.id, { teamId: team.id }).expect(200)
    expect(moved.body.conversation).toMatchObject({ teamId: team.id, assignedAgentId: null })

    await patch(shop.owner, second.id, { assignedAgentId: secondAgent.userId }).expect(200)
    const kept = await patch(shop.owner, second.id, { teamId: team.id }).expect(200)
    expect(kept.body.conversation.assignedAgentId).toBe(secondAgent.userId)

    const listed = await send(shop.agent, 'get', `/api/conversations?teamId=${team.id}&view=unassigned`).expect(200)
    expect(listed.body.conversations.map((conversation) => conversation.id)).toEqual([first.id])
    const { events } = (await send(shop.owner, 'get', `/api/conversations/${first.id}/events`).expect(200)).body
    expect(events.find((event) => event.type === 'team_changed').details).toEqual({ previousTeamId: null, newTeamId: team.id })

    await send(shop.owner, 'delete', `/api/teams/${team.id}`).expect(204)
    expect((await read(first.id)).teamId).toBeNull()
  })
})

describe('automatic assignment', () => {
  it('is off until someone switches it on, and only for managers', async () => {
    await setActive([shop.agent])
    expect(await readAssignee((await startChat()).id)).toBeNull()
    await send(shop.agent, 'put', '/api/business/routing', { autoAssign: true, defaultTeamId: null }).expect(403)
    expect((await send(shop.owner, 'get', '/api/business/routing').expect(200)).body.routing).toEqual({ autoAssign: false, defaultTeamId: null })
    await send(shop.owner, 'put', '/api/business/routing', { autoAssign: true }).expect(400)
  })

  it('takes turns between the people who are there', async () => {
    await setRouting(true)
    await setActive([shop.agent, secondAgent])
    const chats = [await startChat(), await startChat(), await startChat()]
    const { rows } = await pool.query('SELECT id, assigned_agent_id FROM conversations')
    const assignees = chats.map((chat) => rows.find((row) => row.id === chat.id).assigned_agent_id)
    expect(new Set(assignees.slice(0, 2))).toEqual(new Set([shop.agent.userId, secondAgent.userId]))
    expect(assignees[2]).toBe(assignees[0])

    const { events } = (await send(shop.owner, 'get', `/api/conversations/${chats[0].id}/events`).expect(200)).body
    expect(events).toEqual([expect.objectContaining({ type: 'assigned', actorType: 'system', details: { previousAssigneeId: null, newAssigneeId: assignees[0], isAutomatic: true } })])
  })

  it('gives two chats that start together to two people', async () => {
    await setRouting(true)
    await setActive([shop.agent, secondAgent])
    await Promise.all([startChat(), startChat()])
    const { rows } = await pool.query('SELECT DISTINCT assigned_agent_id FROM conversations')
    expect(rows).toHaveLength(2)
  })

  it('stays in the team, and unassigned when nobody of it is there', async () => {
    const team = await createTeam('Sales', [secondAgent])
    await setRouting(true, team.id)
    await setActive([shop.agent, secondAgent])
    expect(await read((await startChat()).id)).toMatchObject({ teamId: team.id, assignedAgentId: secondAgent.userId })
    await setActive([shop.agent])
    expect(await read((await startChat()).id)).toMatchObject({ teamId: team.id, assignedAgentId: null })
  })

  it('assigns on a move to a team, unless the same request says who', async () => {
    const team = await createTeam('Sales', [secondAgent])
    const [first, second] = [await startChat(), await startChat()]
    await setRouting(true)
    await setActive([secondAgent])
    expect((await patch(shop.agent, first.id, { teamId: team.id }).expect(200)).body.conversation.assignedAgentId).toBe(secondAgent.userId)
    expect((await patch(shop.agent, second.id, { teamId: team.id, assignedAgentId: null }).expect(200)).body.conversation.assignedAgentId).toBeNull()
  })

  it('never gives an escalation back to the person who asked for help', async () => {
    const conversation = await startChat()
    await setRouting(true)
    await setActive([shop.agent])
    expect((await patch(shop.agent, conversation.id, { status: 'escalated' }).expect(200)).body.conversation.assignedAgentId).toBeNull()
  })

  it('assigns a conversation that the customer reopens, and leaves an assigned one alone', async () => {
    const conversation = await startChat()
    await patch(shop.owner, conversation.id, { status: 'resolved' }).expect(200)
    await setRouting(true)
    await setActive([secondAgent])
    await postVisitorMessage(app, { sessionToken: conversation.sessionToken, body: 'One more question' })
    expect(await readAssignee(conversation.id)).toBe(secondAgent.userId)

    await patch(shop.owner, conversation.id, { assignedAgentId: shop.agent.userId }).expect(200)
    await patch(shop.owner, conversation.id, { status: 'escalated' }).expect(200)
    expect(await readAssignee(conversation.id)).toBe(shop.agent.userId)
  })

  it('does nothing while the AI answers', async () => {
    await pool.query("UPDATE business_ai_settings SET default_mode = 'ai' WHERE business_id = $1", [shop.businessId])
    await setRouting(true)
    await setActive([shop.agent])
    expect(await readAssignee((await startChat()).id)).toBeNull()
  })

  it('still emails everyone who wants it, because nobody chose the assignee', async () => {
    await setRouting(true)
    await setActive([shop.agent])
    const { id: conversationId } = await startChat()
    const claim = () => claimEscalationEmailRecipients(pool, { businessId: shop.businessId, conversationId, actorUserId: null, pauseMinutes: 0 })
    expect(await claim()).toHaveLength(2)
    await patch(shop.owner, conversationId, { assignedAgentId: secondAgent.userId }).expect(200)
    expect(await claim()).toEqual([])
  })
})
