import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { setEmailTransport, createMemoryEmailTransport } from '../src/email/emailTransport.js'
import {
  prepareTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
} from './helpers/databaseTestHelper.js'
import {
  createBusinessWithStaff,
  countSessionsForUser,
  TEST_PASSWORD,
} from './helpers/staffTestHelper.js'

// #207: pending invitations on the Team page, the invitation preview, and ownership transfer.

const INVITATIONS_PATH = '/api/users/invitations'
const PREVIEW_PATH = '/api/authentication/invitation-preview'
const ACCEPT_PATH = '/api/authentication/accept-invitation'
const TRANSFER_PATH = '/api/users/ownership-transfer'
const INVALID_INVITATION_MESSAGE = 'This invitation link is invalid, already used or expired.'

function readTokenFromLink(invitationLink) {
  return invitationLink.split('#token=')[1]
}

async function invite(staffMember, body) {
  const response = await request(app).post(INVITATIONS_PATH).set('Cookie', staffMember.cookieHeader).send(body)
  if (response.status !== 201) {
    throw new Error(`Invitation failed with ${response.status}: ${JSON.stringify(response.body)}`)
  }
  return response.body
}

function listInvitations(staffMember) {
  return request(app).get(INVITATIONS_PATH).set('Cookie', staffMember.cookieHeader)
}

function transfer(staffMember, body) {
  return request(app).post(TRANSFER_PATH).set('Cookie', staffMember.cookieHeader).send(body)
}

async function markEmailVerified(userId) {
  await pool.query('UPDATE users SET email_verified_at = now() WHERE id = $1', [userId])
}

async function readRole(userId) {
  const result = await pool.query('SELECT role FROM users WHERE id = $1', [userId])
  return result.rows[0].role
}

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
  setEmailTransport(null)
})

afterAll(async () => {
  setEmailTransport(null)
  await closeTestDatabase()
})

describe('pending invitations', () => {
  it('lists open invitations, expired ones included, and not accepted ones', async () => {
    const business = await createBusinessWithStaff('pending')
    const openBody = await invite(business.admin, { email: 'open@pending.test', role: 'agent' })
    const expiredBody = await invite(business.owner, { email: 'late@pending.test', role: 'admin' })
    await pool.query(
      `UPDATE user_invitations SET created_at = now() - interval '9 days', expires_at = now() - interval '2 days'
       WHERE id = $1`,
      [expiredBody.invitation.id],
    )
    const acceptedBody = await invite(business.owner, { email: 'done@pending.test', role: 'agent' })
    await request(app)
      .post(ACCEPT_PATH)
      .send({ token: readTokenFromLink(acceptedBody.invitationLink), name: 'Dana Done', password: TEST_PASSWORD })

    const response = await listInvitations(business.owner)

    expect(response.status).toBe(200)
    expect(response.body.invitations).toEqual([
      expect.objectContaining({ id: openBody.invitation.id, email: 'open@pending.test', isExpired: false }),
      expect.objectContaining({ id: expiredBody.invitation.id, email: 'late@pending.test', isExpired: true }),
    ])
    expect(JSON.stringify(response.body)).not.toContain('token')
  })

  it('does not show another business its invitations, nor let agents see them', async () => {
    const business = await createBusinessWithStaff('mine')
    const otherBusiness = await createBusinessWithStaff('theirs')
    await invite(otherBusiness.owner, { email: 'secret@theirs.test', role: 'agent' })

    expect((await listInvitations(business.owner)).body.invitations).toEqual([])
    expect((await listInvitations(business.agent)).status).toBe(403)
  })

  it('cancels an invitation so its link stops working, within the business only', async () => {
    const business = await createBusinessWithStaff('cancel')
    const otherBusiness = await createBusinessWithStaff('elsewhere')
    const body = await invite(business.owner, { email: 'gone@cancel.test', role: 'agent' })
    const invitationPath = `${INVITATIONS_PATH}/${body.invitation.id}`

    const otherResponse = await request(app).delete(invitationPath).set('Cookie', otherBusiness.owner.cookieHeader)
    expect(otherResponse.status).toBe(404)

    const response = await request(app).delete(invitationPath).set('Cookie', business.admin.cookieHeader)
    expect(response.status).toBe(204)

    const previewResponse = await request(app).post(PREVIEW_PATH).send({ token: readTokenFromLink(body.invitationLink) })
    expect(previewResponse.status).toBe(400)
    expect((await request(app).delete(invitationPath).set('Cookie', business.admin.cookieHeader)).status).toBe(404)
    expect((await request(app).delete(`${INVITATIONS_PATH}/not-a-uuid`).set('Cookie', business.admin.cookieHeader)).status).toBe(404)
  })

  it('resends with a new link and expiry: the old link stops working', async () => {
    const business = await createBusinessWithStaff('resend')
    const body = await invite(business.owner, { email: 'again@resend.test', role: 'admin' })
    await pool.query(
      `UPDATE user_invitations SET created_at = now() - interval '9 days', expires_at = now() - interval '2 days'`,
    )

    const response = await request(app)
      .post(`${INVITATIONS_PATH}/${body.invitation.id}/resend`)
      .set('Cookie', business.admin.cookieHeader)

    expect(response.status).toBe(201)
    expect(response.body.invitation).toMatchObject({
      email: 'again@resend.test',
      role: 'admin',
      invitedByUserId: business.admin.userId,
      isExpired: false,
    })
    const oldToken = readTokenFromLink(body.invitationLink)
    const newToken = readTokenFromLink(response.body.invitationLink)
    expect(newToken).not.toBe(oldToken)
    expect((await request(app).post(PREVIEW_PATH).send({ token: oldToken })).status).toBe(400)
    expect((await request(app).post(PREVIEW_PATH).send({ token: newToken })).status).toBe(200)
  })

  it('emails the resent invitation, without the link in the response, when email is on', async () => {
    const business = await createBusinessWithStaff('mailed')
    const body = await invite(business.owner, { email: 'mail@mailed.test', role: 'agent' })
    setEmailTransport(createMemoryEmailTransport())

    const response = await request(app)
      .post(`${INVITATIONS_PATH}/${body.invitation.id}/resend`)
      .set('Cookie', business.owner.cookieHeader)

    expect(response.status).toBe(201)
    expect(response.body.invitationLink).toBeUndefined()
    const jobResult = await pool.query(
      `SELECT count(*)::int AS job_count FROM jobs WHERE payload->>'template' = 'invitation'`,
    )
    expect(jobResult.rows[0].job_count).toBe(1)
  })
})

describe('invitations sent by a removed or demoted staff member (#152)', () => {
  async function expectLinkDead(invitationLink) {
    const response = await request(app)
      .post(ACCEPT_PATH)
      .send({ token: readTokenFromLink(invitationLink), name: 'Rogue Return', password: TEST_PASSWORD })
    expect(response.status).toBe(400)
    expect(response.body.error).toBe(INVALID_INVITATION_MESSAGE)
  }

  it('cancels them when the admin is removed, and keeps everyone else\'s', async () => {
    const business = await createBusinessWithStaff('rogue')
    const rogueBody = await invite(business.admin, { email: 'backdoor@rogue.test', role: 'admin' })
    const ownerBody = await invite(business.owner, { email: 'fine@rogue.test', role: 'agent' })

    const response = await request(app)
      .delete(`/api/users/${business.admin.userId}`)
      .set('Cookie', business.owner.cookieHeader)
    expect(response.status).toBe(204)

    await expectLinkDead(rogueBody.invitationLink)
    const listed = (await listInvitations(business.owner)).body.invitations
    expect(listed).toEqual([expect.objectContaining({ id: ownerBody.invitation.id })])
  })

  it('cancels them when the admin is demoted to agent', async () => {
    const business = await createBusinessWithStaff('demote')
    const rogueBody = await invite(business.admin, { email: 'backdoor@demote.test', role: 'admin' })

    const response = await request(app)
      .patch(`/api/users/${business.admin.userId}`)
      .set('Cookie', business.owner.cookieHeader)
      .send({ role: 'agent' })
    expect(response.status).toBe(200)

    await expectLinkDead(rogueBody.invitationLink)
    expect((await listInvitations(business.owner)).body.invitations).toEqual([])
  })

  it('leaves them alone when the role does not actually change', async () => {
    const business = await createBusinessWithStaff('same')
    const body = await invite(business.admin, { email: 'kept@same.test', role: 'agent' })

    await request(app)
      .patch(`/api/users/${business.admin.userId}`)
      .set('Cookie', business.owner.cookieHeader)
      .send({ role: 'admin' })

    expect((await listInvitations(business.owner)).body.invitations).toEqual([
      expect.objectContaining({ id: body.invitation.id }),
    ])
  })
})

describe('POST /api/authentication/invitation-preview', () => {
  it('shows the workspace, email, role and inviter before accepting', async () => {
    const business = await createBusinessWithStaff('preview')
    const body = await invite(business.owner, { email: 'see@preview.test', role: 'agent' })

    const response = await request(app).post(PREVIEW_PATH).send({ token: readTokenFromLink(body.invitationLink) })

    expect(response.status).toBe(200)
    expect(response.body.invitation).toEqual({
      businessName: 'preview Shop',
      email: 'see@preview.test',
      role: 'agent',
      inviterName: 'Olivia Owner',
    })
  })

  it('answers the same for an unknown, used or expired token', async () => {
    const business = await createBusinessWithStaff('used')
    const body = await invite(business.owner, { email: 'used@used.test', role: 'agent' })
    const token = readTokenFromLink(body.invitationLink)
    await request(app).post(ACCEPT_PATH).send({ token, name: 'Una Used', password: TEST_PASSWORD })

    for (const candidateToken of [token, 'x'.repeat(43)]) {
      const response = await request(app).post(PREVIEW_PATH).send({ token: candidateToken })
      expect(response.status).toBe(400)
      expect(response.body.error).toBe(INVALID_INVITATION_MESSAGE)
    }
    expect((await request(app).post(PREVIEW_PATH).send({})).status).toBe(400)
  })
})

describe('POST /api/users/ownership-transfer', () => {
  it('makes a verified admin the owner and the owner an admin, ending only the new owner\'s sessions', async () => {
    const business = await createBusinessWithStaff('handover')
    await markEmailVerified(business.admin.userId)

    const response = await transfer(business.owner, { userId: business.admin.userId, password: TEST_PASSWORD })

    expect(response.status).toBe(200)
    expect(response.body.newOwner).toMatchObject({ id: business.admin.userId, role: 'owner' })
    expect(response.body.formerOwner).toEqual({ id: business.owner.userId, role: 'admin' })
    expect(await readRole(business.admin.userId)).toBe('owner')
    expect(await readRole(business.owner.userId)).toBe('admin')
    expect(await countSessionsForUser(business.admin.userId)).toBe(0)

    // The former owner stays signed in, now as an admin: owner-only actions are refused.
    const meResponse = await request(app).get('/api/authentication/me').set('Cookie', business.owner.cookieHeader)
    expect(meResponse.body.user.role).toBe('admin')
    const againResponse = await transfer(business.owner, { userId: business.admin.userId, password: TEST_PASSWORD })
    expect(againResponse.status).toBe(403)
  })

  it('refuses a wrong password with 403 and changes nothing', async () => {
    const business = await createBusinessWithStaff('wrongpass')
    await markEmailVerified(business.admin.userId)

    const response = await transfer(business.owner, { userId: business.admin.userId, password: 'not-the-password' })

    expect(response.status).toBe(403)
    expect(response.body.error).toBe('The password is not correct.')
    expect(await readRole(business.owner.userId)).toBe('owner')
  })

  it('refuses an agent, an unverified admin, yourself and someone from another business', async () => {
    const business = await createBusinessWithStaff('refuse')
    const otherBusiness = await createBusinessWithStaff('foreign')
    await markEmailVerified(business.agent.userId)
    await markEmailVerified(otherBusiness.admin.userId)

    const agentResponse = await transfer(business.owner, { userId: business.agent.userId, password: TEST_PASSWORD })
    expect(agentResponse.status).toBe(409)
    expect(agentResponse.body.error).toBe('Only an admin can become the owner. Make them an admin first.')

    const unverifiedResponse = await transfer(business.owner, { userId: business.admin.userId, password: TEST_PASSWORD })
    expect(unverifiedResponse.status).toBe(409)
    expect(unverifiedResponse.body.error).toMatch(/^They need to confirm their email address first\./)

    const selfResponse = await transfer(business.owner, { userId: business.owner.userId, password: TEST_PASSWORD })
    expect(selfResponse.status).toBe(400)

    const foreignResponse = await transfer(business.owner, {
      userId: otherBusiness.admin.userId,
      password: TEST_PASSWORD,
    })
    expect(foreignResponse.status).toBe(404)
    expect(await readRole(business.owner.userId)).toBe('owner')
  })

  it('is for the owner only', async () => {
    const business = await createBusinessWithStaff('adminonly')
    await markEmailVerified(business.admin.userId)

    const response = await transfer(business.admin, { userId: business.admin.userId, password: TEST_PASSWORD })

    expect(response.status).toBe(403)
    expect(await readRole(business.owner.userId)).toBe('owner')
  })

  it('refuses while the workspace is scheduled for deletion', async () => {
    const business = await createBusinessWithStaff('dying')
    await markEmailVerified(business.admin.userId)
    await pool.query(
      `UPDATE businesses SET deletion_requested_at = now(), deletion_due_at = now() + interval '14 days' WHERE id = $1`,
      [business.businessId],
    )

    const response = await transfer(business.owner, { userId: business.admin.userId, password: TEST_PASSWORD })

    expect(response.status).toBe(409)
    expect(await readRole(business.owner.userId)).toBe('owner')
  })

  it('lets the database hold one owner per business only', async () => {
    const business = await createBusinessWithStaff('unique')

    await expect(
      pool.query(`UPDATE users SET role = 'owner' WHERE id = $1`, [business.admin.userId]),
    ).rejects.toMatchObject({ code: '23505' })
  })
})
