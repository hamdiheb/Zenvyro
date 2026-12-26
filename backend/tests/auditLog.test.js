import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { clearTestDatabase, closeTestDatabase, ownerPool, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff, TEST_PASSWORD } from './helpers/staffTestHelper.js'

// The workspace audit log (#211): written by the actions themselves, read by owners and admins.

const PATH = '/api/audit-log'
const WIDGET_SETTINGS = {
  brandColor: null, position: 'right', greeting: null, launcherText: null, replyTimeText: null, requireName: false,
  requireEmail: false, offlineMessage: null, timezone: 'UTC', businessHours: null, showOnlineStatus: true,
}
const AI_SETTINGS = {
  brandVoiceGuidelines: 'Warm.', aiInstructions: 'Be brief.', escalationRules: [], defaultMode: 'human',
  copilotBypassPolicy: 'managers_only', modelTier: 'standard',
}

let shop

beforeAll(prepareTestDatabase)
beforeEach(async () => {
  await clearTestDatabase()
  shop = await createBusinessWithStaff('audit')
})
afterAll(closeTestDatabase)

const asPerson = (person, method, path, body) => {
  const call = request(app)[method](path).set('Cookie', person.cookieHeader)
  return body === undefined ? call : call.send(body)
}
const readLog = async (person = shop.owner, query = '') => (await asPerson(person, 'get', `${PATH}${query}`)).body
const actionsOf = (log) => log.events.map((event) => event.action)

describe('what is written', () => {
  it('records sign-ins, invitations, role changes, removals and ownership transfers, with who did it', async () => {
    await request(app).post('/api/authentication/sign-in').send({ email: 'owner@audit.test', password: TEST_PASSWORD })
    const invitation = await asPerson(shop.admin, 'post', '/api/users/invitations', { email: 'new@audit.test', role: 'agent' })
    await asPerson(shop.owner, 'delete', `/api/users/invitations/${invitation.body.invitation.id}`)
    await asPerson(shop.owner, 'patch', `/api/users/${shop.agent.userId}`, { role: 'admin' })
    await asPerson(shop.owner, 'delete', `/api/users/${shop.agent.userId}`)
    await pool.query('UPDATE users SET email_verified_at = now() WHERE id = $1', [shop.admin.userId])
    await asPerson(shop.owner, 'post', '/api/users/ownership-transfer', { userId: shop.admin.userId, password: TEST_PASSWORD })

    const { events } = await readLog(shop.owner)
    const find = (action) => events.find((event) => event.action === action)
    expect(actionsOf({ events }).reverse()).toEqual([
      'auth.signed_in', 'team.invitation_sent', 'team.invitation_cancelled', 'team.role_changed', 'team.member_removed', 'team.ownership_transferred',
    ])
    expect(find('auth.signed_in').actor).toMatchObject({ id: shop.owner.userId })
    expect(find('team.invitation_sent')).toMatchObject({ actor: { id: shop.admin.userId }, targetType: 'invitation', details: { role: 'agent' } })
    expect(find('team.role_changed')).toMatchObject({ targetId: shop.agent.userId, details: { previousRole: 'agent', newRole: 'admin' } })
    expect(find('team.member_removed')).toMatchObject({ actor: { id: shop.owner.userId }, details: { role: 'admin' } })
    expect(find('team.ownership_transferred')).toMatchObject({ targetId: shop.admin.userId })
  })

  it('records accepted invitations, password and email changes, settings and key rotations', async () => {
    const invitation = await asPerson(shop.owner, 'post', '/api/users/invitations', { email: 'joiner@audit.test', role: 'agent' })
    const token = invitation.body.invitationLink.split('#token=')[1]
    await request(app).post('/api/authentication/accept-invitation').send({ token, name: 'Joiner', password: TEST_PASSWORD })
    await asPerson(shop.owner, 'post', '/api/account/password', { currentPassword: TEST_PASSWORD, newPassword: 'another-long-password' })
    await asPerson(shop.owner, 'post', '/api/account/email-change', { email: 'new-owner@audit.test', password: 'another-long-password' })
    await asPerson(shop.owner, 'patch', '/api/business', { name: 'Renamed Shop', privacyNoticeUrl: 'https://shop.example/privacy' })
    await asPerson(shop.owner, 'post', '/api/business/widget-key/rotate')
    await asPerson(shop.owner, 'put', '/api/business/widget-settings', WIDGET_SETTINGS)
    await asPerson(shop.owner, 'put', '/api/business-settings/ai', AI_SETTINGS)

    const { events } = await readLog(shop.owner)
    expect(actionsOf({ events }).reverse()).toEqual([
      'team.invitation_sent', 'team.invitation_accepted', 'auth.password_changed', 'auth.email_changed', 'business.updated',
      'business.widget_key_rotated', 'widget.settings_changed', 'ai.settings_changed',
    ])
    expect(events.find((event) => event.action === 'business.updated').details).toEqual({ fields: ['name', 'privacyNoticeUrl'] })
    expect(events.find((event) => event.action === 'team.invitation_accepted').actor.name).toBe('Joiner')
  })

  it('never keeps an email, a name, a key or a link', async () => {
    await asPerson(shop.owner, 'post', '/api/users/invitations', { email: 'secret@audit.test', role: 'agent' })
    await asPerson(shop.owner, 'patch', '/api/business', { name: 'Secret Name Shop', allowedWidgetOrigins: ['https://secret.example'] })
    const widgetKey = (await pool.query('SELECT widget_key FROM businesses')).rows[0].widget_key
    await asPerson(shop.owner, 'post', '/api/business/widget-key/rotate')
    const stored = JSON.stringify((await pool.query('SELECT * FROM audit_log')).rows)
    for (const secret of ['secret@audit.test', 'Secret Name', 'secret.example', widgetKey, 'accept-invitation', 'token']) {
      expect(stored).not.toContain(secret)
    }
  })

  it('writes nothing for an action that failed', async () => {
    await asPerson(shop.owner, 'patch', `/api/users/${shop.owner.userId}`, { role: 'agent' })
    await asPerson(shop.owner, 'post', '/api/account/password', { currentPassword: 'wrong-password-here', newPassword: 'another-long-password' })
    await request(app).post('/api/authentication/sign-in').send({ email: 'owner@audit.test', password: 'wrong-password-here' })
    expect((await readLog()).events).toEqual([])
  })

  it('cannot be edited, only deleted by the retention sweep', async () => {
    await asPerson(shop.owner, 'patch', '/api/business', { name: 'Renamed Shop' })
    await expect(ownerPool.query("UPDATE audit_log SET action = 'x.y'")).rejects.toThrow(/append-only/)
    await expect(pool.query('UPDATE audit_log SET details = $1', ['{}'])).rejects.toThrow(/append-only/)
  })
})

describe('reading it', () => {
  async function fillLog() {
    for (const role of ['agent', 'admin']) {
      await asPerson(shop.owner, 'post', '/api/users/invitations', { email: `${role}@invited.test`, role })
    }
    await asPerson(shop.admin, 'patch', '/api/business', { name: 'Renamed Shop' })
    await asPerson(shop.owner, 'post', '/api/business/widget-key/rotate')
  }

  it('lists newest first, in pages', async () => {
    await fillLog()
    const first = await readLog(shop.owner, '?limit=3')
    expect(actionsOf(first)).toEqual(['business.widget_key_rotated', 'business.updated', 'team.invitation_sent'])
    expect(first.nextCursor).toEqual(expect.any(String))
    const second = await readLog(shop.owner, `?limit=3&cursor=${first.nextCursor}`)
    expect(actionsOf(second)).toEqual(['team.invitation_sent'])
    expect(second.nextCursor).toBeNull()
  })

  it('filters by kind, by action, by person and by date', async () => {
    await fillLog()
    expect(actionsOf(await readLog(shop.owner, '?action=team'))).toEqual(['team.invitation_sent', 'team.invitation_sent'])
    expect(actionsOf(await readLog(shop.owner, '?action=business.updated'))).toEqual(['business.updated'])
    expect(actionsOf(await readLog(shop.owner, `?actorUserId=${shop.admin.userId}`))).toEqual(['business.updated'])
    expect((await readLog(shop.owner, '?from=2100-01-01')).events).toEqual([])
    expect((await readLog(shop.owner, '?to=2000-01-01')).events).toEqual([])
    expect((await readLog(shop.owner, '?from=2000-01-01&to=2100-01-01')).events).toHaveLength(4)
  })

  it('refuses a filter that makes no sense', async () => {
    for (const query of ['?action=Team!', '?actorUserId=7', '?from=yesterday', '?cursor=abc', '?limit=0', '?limit=101', '?action=a&action=b']) {
      expect((await asPerson(shop.owner, 'get', `${PATH}${query}`)).status).toBe(400)
    }
  })

  it('is for owners and admins, and shows each business only its own', async () => {
    await fillLog()
    expect((await asPerson(shop.admin, 'get', PATH)).status).toBe(200)
    expect((await asPerson(shop.agent, 'get', PATH)).status).toBe(403)
    expect((await request(app).get(PATH)).status).toBe(401)
    const other = await createBusinessWithStaff('elsewhere')
    expect((await readLog(other.owner)).events).toEqual([])
    await asPerson(other.owner, 'patch', '/api/business', { name: 'Other Name' })
    expect(actionsOf(await readLog(other.owner))).toEqual(['business.updated'])
    expect(actionsOf(await readLog(shop.owner))).not.toContain('business.updated.other')
    expect((await readLog(shop.owner)).events).toHaveLength(4)
  })
})
