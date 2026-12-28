import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { configSnapshotCache } from '../src/modules/businessConfig/configSnapshotCache.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase } from './helpers/databaseTestHelper.js'

// Restoring an old configuration version (#234).
const RULES_PATH = '/api/business-rules'
const SETTINGS_PATH = '/api/business-settings/ai'
const VERSIONS_PATH = '/api/business-config-versions'

const SETTINGS = {
  brandVoiceGuidelines: 'Warm and brief.',
  aiInstructions: 'Never promise refunds.',
  escalationRules: [{ condition: 'keyword', value: 'lawyer', action: 'escalate_conversation' }],
  defaultMode: 'human',
  copilotBypassPolicy: 'managers_only',
  modelTier: 'premium',
  handBackPolicy: 'managers_only',
}

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  configSnapshotCache.clear()
  await clearTestDatabase()
})

afterAll(async () => {
  await closeTestDatabase()
})

async function send(method, path, cookieHeader, body) {
  return request(app)[method](path).set('Cookie', cookieHeader).send(body)
}

async function listVersions(cookieHeader) {
  return (await send('get', VERSIONS_PATH, cookieHeader)).body.configVersions
}

function restore(cookieHeader, configVersionId) {
  return send('post', `${VERSIONS_PATH}/${configVersionId}/restore`, cookieHeader)
}

async function addRule(cookieHeader, title) {
  const response = await send('post', RULES_PATH, cookieHeader, { title, description: `${title} description` })
  return response.body.rule
}

describe('restoring a configuration version', () => {
  it('brings back settings and rules as a new version and keeps the history', async () => {
    const { owner, businessId } = await createBusinessWithStaff('restore-full')
    const cookie = owner.cookieHeader
    const keptRule = await addRule(cookie, 'Kept')
    const deletedRule = await addRule(cookie, 'Deleted later')
    await send('put', SETTINGS_PATH, cookie, SETTINGS)
    const [goodVersion] = await listVersions(cookie)

    await send('patch', `${RULES_PATH}/${keptRule.id}`, cookie, { title: 'Changed', isEnabled: false })
    await send('delete', `${RULES_PATH}/${deletedRule.id}`, cookie)
    await addRule(cookie, 'Added later')
    await send('put', SETTINGS_PATH, cookie, { ...SETTINGS, aiInstructions: 'Other.', handBackPolicy: 'all_staff', escalationRules: [] })
    const versionsBefore = await listVersions(cookie)

    const response = await restore(cookie, goodVersion.id)
    expect(response.status).toBe(201)
    expect(response.body.configVersion).toMatchObject({
      versionNumber: versionsBefore[0].versionNumber + 1,
      isActive: true,
      createdByUserId: owner.userId,
      snapshot: goodVersion.snapshot,
    })

    const versionsAfter = await listVersions(cookie)
    expect(versionsAfter).toHaveLength(versionsBefore.length + 1)
    expect(versionsAfter[0]).toMatchObject({ id: response.body.configVersion.id, isActive: true })
    expect(versionsAfter.slice(1).map((version) => version.snapshot)).toEqual(versionsBefore.map((version) => version.snapshot))

    const { rules } = (await send('get', RULES_PATH, cookie)).body
    expect(rules.map((rule) => rule.title).sort()).toEqual(['Deleted later', 'Kept'])
    expect((await send('get', SETTINGS_PATH, cookie)).body.settings).toMatchObject(SETTINGS)

    const audit = await pool.query(
      `SELECT actor_user_id, details FROM audit_log WHERE action = 'ai.settings_restored' AND business_id = $1`,
      [businessId],
    )
    expect(audit.rows).toEqual([{ actor_user_id: owner.userId, details: { restoredVersionNumber: goodVersion.versionNumber } }])
  })

  it('can go back to a version without rules', async () => {
    const { owner } = await createBusinessWithStaff('restore-empty')
    const [firstVersion] = await listVersions(owner.cookieHeader)
    await addRule(owner.cookieHeader, 'A rule')
    expect((await restore(owner.cookieHeader, firstVersion.id)).body.configVersion.snapshot.rules).toEqual([])
  })

  it('keeps the current hand-back policy when the old version does not name one', async () => {
    const { owner, businessId } = await createBusinessWithStaff('restore-old-shape')
    await send('put', SETTINGS_PATH, owner.cookieHeader, SETTINGS)
    const oldSettings = { ...SETTINGS, handBackPolicy: undefined, aiInstructions: 'From long ago.' }
    const oldVersion = await pool.query(
      `INSERT INTO business_config_versions (business_id, version_number, snapshot) VALUES ($1, 90, $2::jsonb) RETURNING id`,
      [businessId, JSON.stringify({ settings: oldSettings, rules: [] })],
    )
    const response = await restore(owner.cookieHeader, oldVersion.rows[0].id)
    expect(response.body.configVersion.snapshot.settings).toEqual({ ...SETTINGS, aiInstructions: 'From long ago.' })
  })

  it('refuses the version in use, and writes nothing', async () => {
    const { owner } = await createBusinessWithStaff('restore-active')
    const [activeVersion] = await listVersions(owner.cookieHeader)
    expect((await restore(owner.cookieHeader, activeVersion.id)).status).toBe(409)
    expect(await listVersions(owner.cookieHeader)).toHaveLength(1)
  })

  it('does not turn AI on in a workspace that is not verified', async () => {
    const { owner } = await createBusinessWithStaff('restore-unverified')
    await send('put', SETTINGS_PATH, owner.cookieHeader, { ...SETTINGS, defaultMode: 'ai' })
    const [aiVersion] = await listVersions(owner.cookieHeader)
    expect(aiVersion.snapshot.settings.defaultMode).toBe('ai')
    await send('put', SETTINGS_PATH, owner.cookieHeader, SETTINGS)
    await pool.query(`UPDATE users SET email_verified_at = NULL WHERE id = $1`, [owner.userId])
    expect((await restore(owner.cookieHeader, aiVersion.id)).status).toBe(403)
    expect((await send('get', SETTINGS_PATH, owner.cookieHeader)).body.settings.defaultMode).toBe('human')
  })

  it('is for owners and admins, and only for their own business', async () => {
    const alpha = await createBusinessWithStaff('restore-alpha')
    const beta = await createBusinessWithStaff('restore-beta')
    const [alphaVersion] = await listVersions(alpha.owner.cookieHeader)
    await addRule(alpha.owner.cookieHeader, 'A rule')

    expect((await restore(alpha.agent.cookieHeader, alphaVersion.id)).status).toBe(403)
    expect((await restore(beta.owner.cookieHeader, alphaVersion.id)).status).toBe(404)
    expect((await restore(alpha.owner.cookieHeader, 'not-an-id')).status).toBe(404)
    expect((await request(app).post(`${VERSIONS_PATH}/${alphaVersion.id}/restore`)).status).toBe(401)
    expect(await listVersions(alpha.owner.cookieHeader)).toHaveLength(2)
    expect(await listVersions(beta.owner.cookieHeader)).toHaveLength(1)
  })
})
