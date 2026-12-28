import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { configSnapshotCache, createConfigSnapshotCache } from '../src/modules/businessConfig/configSnapshotCache.js'
import { getActiveConfigForBusiness } from '../src/modules/businessConfig/businessConfigService.js'
import {
  prepareTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
} from './helpers/databaseTestHelper.js'
import { startVisitorConversation } from './helpers/widgetTestHelper.js'

const RULES_PATH = '/api/business-rules'
const ARTICLES_PATH = '/api/knowledge-articles'
const SETTINGS_PATH = '/api/business-settings/ai'
const VERSIONS_PATH = '/api/business-config-versions'
const UNKNOWN_ID = '11111111-1111-4111-8111-111111111111'

const VALID_SETTINGS = {
  brandVoiceGuidelines: 'Warm and brief.',
  aiInstructions: 'Never promise refunds.',
  escalationRules: [{ condition: 'keyword', value: 'lawyer', action: 'escalate_conversation' }],
  defaultMode: 'ai',
  copilotBypassPolicy: 'managers_only',
  modelTier: 'premium',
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

async function listVersions(cookieHeader) {
  const response = await request(app).get(VERSIONS_PATH).set('Cookie', cookieHeader)
  return response.body.configVersions
}

async function createRule(cookieHeader, overrides = {}) {
  return request(app)
    .post(RULES_PATH)
    .set('Cookie', cookieHeader)
    .send({ title: 'No refunds over 100', description: 'Escalate refunds above 100 euros.', ...overrides })
}

describe('business config versions', () => {
  it('gives a new business default settings and version 1', async () => {
    const { owner } = await createBusinessWithStaff('config-initial')
    const versions = await listVersions(owner.cookieHeader)
    expect(versions).toHaveLength(1)
    expect(versions[0]).toMatchObject({ versionNumber: 1, isActive: true })
    expect(versions[0].snapshot.settings.defaultMode).toBe('human')
    expect(versions[0].snapshot.rules).toEqual([])

    const settingsResponse = await request(app).get(SETTINGS_PATH).set('Cookie', owner.cookieHeader)
    expect(settingsResponse.status).toBe(200)
    expect(settingsResponse.body.settings).toMatchObject({ defaultMode: 'human', modelTier: 'standard' })
  })

  it('saving a rule creates a new version and leaves the previous snapshot unchanged', async () => {
    const { owner } = await createBusinessWithStaff('config-rule-version')
    const [versionOne] = await listVersions(owner.cookieHeader)

    const createResponse = await createRule(owner.cookieHeader)
    expect(createResponse.status).toBe(201)
    expect(createResponse.body.configVersion.versionNumber).toBe(2)

    const versions = await listVersions(owner.cookieHeader)
    expect(versions.map((version) => version.versionNumber)).toEqual([2, 1])
    expect(versions[0].isActive).toBe(true)
    expect(versions[1].isActive).toBe(false)
    expect(versions[0].snapshot.rules).toEqual([
      {
        id: createResponse.body.rule.id,
        title: 'No refunds over 100',
        description: 'Escalate refunds above 100 euros.',
        severity: 'medium',
        isEnabled: true,
      },
    ])
    expect(versions[1].snapshot).toEqual(versionOne.snapshot)
    expect(versions[1].snapshot.rules).toEqual([])
  })

  it('creates a version for every rule update and delete', async () => {
    const { owner } = await createBusinessWithStaff('config-rule-changes')
    const { rule } = (await createRule(owner.cookieHeader)).body

    const updateResponse = await request(app)
      .patch(`${RULES_PATH}/${rule.id}`)
      .set('Cookie', owner.cookieHeader)
      .send({ severity: 'critical', isEnabled: false })
    expect(updateResponse.status).toBe(200)
    expect(updateResponse.body.rule).toMatchObject({ severity: 'critical', isEnabled: false })
    expect(updateResponse.body.configVersion.versionNumber).toBe(3)

    const deleteResponse = await request(app).delete(`${RULES_PATH}/${rule.id}`).set('Cookie', owner.cookieHeader)
    expect(deleteResponse.status).toBe(200)
    expect(deleteResponse.body.configVersion.versionNumber).toBe(4)

    const versions = await listVersions(owner.cookieHeader)
    expect(versions.map((version) => version.snapshot.rules.length)).toEqual([0, 1, 1, 0])
    expect(versions[1].snapshot.rules[0]).toMatchObject({ severity: 'critical', isEnabled: false })
    expect(versions[2].snapshot.rules[0]).toMatchObject({ severity: 'medium', isEnabled: true })
  })

  it('saving settings creates a version and records who saved it', async () => {
    const { owner, admin } = await createBusinessWithStaff('config-settings-version')
    const response = await request(app).put(SETTINGS_PATH).set('Cookie', admin.cookieHeader).send(VALID_SETTINGS)
    expect(response.status).toBe(200)
    expect(response.body.settings).toMatchObject(VALID_SETTINGS)
    expect(response.body.configVersion.versionNumber).toBe(2)

    const versions = await listVersions(owner.cookieHeader)
    expect(versions[0].createdByUserId).toBe(admin.userId)
    expect(versions[0].snapshot.settings).toEqual({ ...VALID_SETTINGS, handBackPolicy: 'all_staff' })
    expect(versions[1].snapshot.settings.defaultMode).toBe('human')
  })

  it('writes no version when a change fails', async () => {
    const { owner } = await createBusinessWithStaff('config-failed-change')
    const missingResponse = await request(app)
      .patch(`${RULES_PATH}/${UNKNOWN_ID}`)
      .set('Cookie', owner.cookieHeader)
      .send({ title: 'x' })
    expect(missingResponse.status).toBe(404)
    const invalidResponse = await createRule(owner.cookieHeader, { severity: 'urgent' })
    expect(invalidResponse.status).toBe(400)
    expect(await listVersions(owner.cookieHeader)).toHaveLength(1)
  })

  it('numbers versions correctly when saves happen at the same time', async () => {
    const { owner } = await createBusinessWithStaff('config-concurrent')
    const responses = await Promise.all(
      Array.from({ length: 6 }, (_unused, index) => createRule(owner.cookieHeader, { title: `Rule ${index}` })),
    )
    expect(responses.map((response) => [response.status, response.body.error])).toEqual(Array(6).fill([201, undefined]))
    const versions = await listVersions(owner.cookieHeader)
    expect(versions.map((version) => version.versionNumber)).toEqual([7, 6, 5, 4, 3, 2, 1])
    expect(versions[0].snapshot.rules).toHaveLength(6)
  })

  it('refuses to change a saved version in the database', async () => {
    const { businessId } = await createBusinessWithStaff('config-immutable')
    await expect(
      pool.query(`UPDATE business_config_versions SET snapshot = '{}'::jsonb WHERE business_id = $1`, [businessId]),
    ).rejects.toThrow(/immutable/)
  })

  it('lets an ai_runs row point at a version of its own business only', async () => {
    const alpha = await createBusinessWithStaff('config-fk-alpha')
    const beta = await createBusinessWithStaff('config-fk-beta')
    const [betaVersion] = await listVersions(beta.owner.cookieHeader)
    await expect(
      pool.query(
        `INSERT INTO ai_runs (business_id, purpose, status, provider, model, prompt_version, config_version_id)
         VALUES ($1, 'draft_review', 'succeeded', 'mock', 'mock', 'v1', $2)`,
        [alpha.businessId, betaVersion.id],
      ),
    ).rejects.toMatchObject({ code: '23503' })
  })
})

describe('business config permissions', () => {
  it('lets agents read but returns 403 on every write', async () => {
    const { owner, agent } = await createBusinessWithStaff('config-agent')
    const { rule } = (await createRule(owner.cookieHeader)).body
    const { article } = (
      await request(app).post(ARTICLES_PATH).set('Cookie', owner.cookieHeader).send({ title: 'Returns', body: 'Thirty days.' })
    ).body

    const writes = [
      request(app).post(RULES_PATH).set('Cookie', agent.cookieHeader).send({ title: 'a', description: 'b' }),
      request(app).patch(`${RULES_PATH}/${rule.id}`).set('Cookie', agent.cookieHeader).send({ title: 'c' }),
      request(app).delete(`${RULES_PATH}/${rule.id}`).set('Cookie', agent.cookieHeader),
      request(app).post(ARTICLES_PATH).set('Cookie', agent.cookieHeader).send({ title: 'a', body: 'b' }),
      request(app).patch(`${ARTICLES_PATH}/${article.id}`).set('Cookie', agent.cookieHeader).send({ title: 'c' }),
      request(app).delete(`${ARTICLES_PATH}/${article.id}`).set('Cookie', agent.cookieHeader),
      request(app).put(SETTINGS_PATH).set('Cookie', agent.cookieHeader).send(VALID_SETTINGS),
    ]
    for (const response of await Promise.all(writes)) {
      expect(response.status).toBe(403)
    }

    for (const path of [RULES_PATH, ARTICLES_PATH, SETTINGS_PATH, VERSIONS_PATH, `${RULES_PATH}/${rule.id}`, `${ARTICLES_PATH}/${article.id}`]) {
      const response = await request(app).get(path).set('Cookie', agent.cookieHeader)
      expect(response.status).toBe(200)
    }
    expect(await listVersions(owner.cookieHeader)).toHaveLength(2)
  })

  it('requires a session', async () => {
    for (const path of [RULES_PATH, ARTICLES_PATH, SETTINGS_PATH, VERSIONS_PATH]) {
      expect((await request(app).get(path)).status).toBe(401)
    }
  })

  it('returns 404 for another business and for a malformed id', async () => {
    const alpha = await createBusinessWithStaff('config-tenant-alpha')
    const beta = await createBusinessWithStaff('config-tenant-beta')
    const { rule } = (await createRule(alpha.owner.cookieHeader)).body
    const { article } = (
      await request(app).post(ARTICLES_PATH).set('Cookie', alpha.owner.cookieHeader).send({ title: 'Secret', body: 'Alpha only.' })
    ).body

    const attempts = [
      request(app).get(`${RULES_PATH}/${rule.id}`).set('Cookie', beta.owner.cookieHeader),
      request(app).patch(`${RULES_PATH}/${rule.id}`).set('Cookie', beta.owner.cookieHeader).send({ title: 'hijack' }),
      request(app).delete(`${RULES_PATH}/${rule.id}`).set('Cookie', beta.owner.cookieHeader),
      request(app).get(`${ARTICLES_PATH}/${article.id}`).set('Cookie', beta.owner.cookieHeader),
      request(app).patch(`${ARTICLES_PATH}/${article.id}`).set('Cookie', beta.owner.cookieHeader).send({ title: 'hijack' }),
      request(app).delete(`${ARTICLES_PATH}/${article.id}`).set('Cookie', beta.owner.cookieHeader),
      request(app).get(`${RULES_PATH}/not-an-id`).set('Cookie', beta.owner.cookieHeader),
      request(app).get(`${ARTICLES_PATH}/not-an-id`).set('Cookie', beta.owner.cookieHeader),
    ]
    for (const response of await Promise.all(attempts)) {
      expect(response.status).toBe(404)
    }

    const alphaRule = await request(app).get(`${RULES_PATH}/${rule.id}`).set('Cookie', alpha.owner.cookieHeader)
    expect(alphaRule.body.rule.title).toBe('No refunds over 100')
    expect(await listVersions(alpha.owner.cookieHeader)).toHaveLength(2)
    expect(await listVersions(beta.owner.cookieHeader)).toHaveLength(1)
  })

  it('lists only the caller business rules and versions', async () => {
    const alpha = await createBusinessWithStaff('config-list-alpha')
    const beta = await createBusinessWithStaff('config-list-beta')
    await createRule(alpha.owner.cookieHeader, { title: 'Alpha rule' })
    const betaRules = await request(app).get(RULES_PATH).set('Cookie', beta.owner.cookieHeader)
    expect(betaRules.body.rules).toEqual([])
  })
})

describe('business AI settings validation', () => {
  it.each([
    ['a missing field', { ...VALID_SETTINGS, modelTier: undefined }],
    ['an unknown default mode', { ...VALID_SETTINGS, defaultMode: 'robot' }],
    ['an unknown Copilot policy', { ...VALID_SETTINGS, copilotBypassPolicy: 'everyone' }],
    ['escalation rules that are not a list', { ...VALID_SETTINGS, escalationRules: 'lawyer' }],
    ['an escalation rule with an unknown condition', { ...VALID_SETTINGS, escalationRules: [{ condition: 'mood', value: 'x', action: 'switch_to_human' }] }],
    ['an escalation rule with an extra key', { ...VALID_SETTINGS, escalationRules: [{ condition: 'keyword', value: 'x', action: 'switch_to_human', extra: 1 }] }],
    ['an empty escalation value', { ...VALID_SETTINGS, escalationRules: [{ condition: 'keyword', value: ' ', action: 'switch_to_human' }] }],
    ['a sentiment rule with a bad value', { ...VALID_SETTINGS, escalationRules: [{ condition: 'sentiment', value: 'angry', action: 'switch_to_human' }] }],
    ['too many escalation rules', { ...VALID_SETTINGS, escalationRules: Array.from({ length: 21 }, () => ({ condition: 'keyword', value: 'x', action: 'switch_to_human' })) }],
  ])('rejects %s with 400', async (_label, body) => {
    const { owner } = await createBusinessWithStaff('config-settings-invalid')
    const response = await request(app).put(SETTINGS_PATH).set('Cookie', owner.cookieHeader).send(body)
    expect(response.status).toBe(400)
    expect(await listVersions(owner.cookieHeader)).toHaveLength(1)
  })
})

describe('default mode', () => {
  async function createConversation(cookieHeader, businessId) {
    const customerResult = await pool.query(`INSERT INTO customers (business_id, name) VALUES ($1, 'Mode Customer') RETURNING id`, [businessId])
    const response = await request(app)
      .post('/api/conversations')
      .set('Cookie', cookieHeader)
      .send({ customerId: customerResult.rows[0].id })
    return response.body.conversation
  }

  it('starts new conversations in the business default mode', async () => {
    const { owner, businessId } = await createBusinessWithStaff('config-default-mode')
    expect((await createConversation(owner.cookieHeader, businessId)).mode).toBe('human')

    await request(app).put(SETTINGS_PATH).set('Cookie', owner.cookieHeader).send(VALID_SETTINGS)
    expect((await createConversation(owner.cookieHeader, businessId)).mode).toBe('ai')
  })

  it('starts widget conversations in the business default mode', async () => {
    const { owner, businessId } = await createBusinessWithStaff('config-widget-mode')
    await request(app).put(SETTINGS_PATH).set('Cookie', owner.cookieHeader).send(VALID_SETTINGS)
    const widgetKey = (await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [businessId])).rows[0].widget_key
    const { conversation } = await startVisitorConversation(app, { widgetKey })
    const modeResult = await pool.query('SELECT mode FROM conversations WHERE id = $1', [conversation.id])
    expect(modeResult.rows[0].mode).toBe('ai')
  })

  it('puts a reopened conversation back in the default mode', async () => {
    const { owner, businessId } = await createBusinessWithStaff('config-reopen-mode')
    const conversation = await createConversation(owner.cookieHeader, businessId)
    await request(app).patch(`/api/conversations/${conversation.id}`).set('Cookie', owner.cookieHeader).send({ status: 'resolved' })

    await request(app).put(SETTINGS_PATH).set('Cookie', owner.cookieHeader).send(VALID_SETTINGS)
    const reopened = await request(app)
      .patch(`/api/conversations/${conversation.id}`)
      .set('Cookie', owner.cookieHeader)
      .send({ status: 'open' })
    expect(reopened.body.conversation.mode).toBe('ai')
  })

  it('keeps the stored hand-back policy when a save leaves it out, and refuses an unknown one', async () => {
    const { owner } = await createBusinessWithStaff('config-hand-back')
    await request(app).put(SETTINGS_PATH).set('Cookie', owner.cookieHeader).send({ ...VALID_SETTINGS, handBackPolicy: 'managers_only' })

    const saved = await request(app).put(SETTINGS_PATH).set('Cookie', owner.cookieHeader).send(VALID_SETTINGS)
    expect(saved.status).toBe(200)
    expect(saved.body.settings.handBackPolicy).toBe('managers_only')

    const invalid = await request(app).put(SETTINGS_PATH).set('Cookie', owner.cookieHeader).send({ ...VALID_SETTINGS, handBackPolicy: 'nobody' })
    expect(invalid.status).toBe(400)
  })
})

describe('knowledge articles', () => {
  async function createArticle(cookieHeader, article) {
    return request(app).post(ARTICLES_PATH).set('Cookie', cookieHeader).send(article)
  }

  it('creates, reads, updates and deletes an article without writing a config version', async () => {
    const { owner } = await createBusinessWithStaff('articles-crud')
    const createResponse = await createArticle(owner.cookieHeader, {
      title: 'Returns',
      body: 'You can return shoes within thirty days.',
      tags: ['returns', ' returns ', 'shoes'],
      language: 'es',
    })
    expect(createResponse.status).toBe(201)
    expect(createResponse.body.article).toMatchObject({ title: 'Returns', tags: ['returns', 'shoes'], language: 'es' })
    const articleId = createResponse.body.article.id

    const updateResponse = await request(app)
      .patch(`${ARTICLES_PATH}/${articleId}`)
      .set('Cookie', owner.cookieHeader)
      .send({ body: 'Sixty days now.' })
    expect(updateResponse.body.article).toMatchObject({ title: 'Returns', body: 'Sixty days now.', language: 'es' })

    expect((await request(app).get(`${ARTICLES_PATH}/${articleId}`).set('Cookie', owner.cookieHeader)).status).toBe(200)
    expect((await request(app).delete(`${ARTICLES_PATH}/${articleId}`).set('Cookie', owner.cookieHeader)).status).toBe(204)
    expect((await request(app).get(`${ARTICLES_PATH}/${articleId}`).set('Cookie', owner.cookieHeader)).status).toBe(404)
    expect(await listVersions(owner.cookieHeader)).toHaveLength(1)
  })

  it('defaults the language to en and validates input', async () => {
    const { owner } = await createBusinessWithStaff('articles-validation')
    expect((await createArticle(owner.cookieHeader, { title: 'A', body: 'B' })).body.article.language).toBe('en')
    for (const bad of [
      { title: 'A' },
      { title: 'A', body: 'B', language: 'english' },
      { title: 'A', body: 'B', tags: 'shoes' },
      { title: '', body: 'B' },
    ]) {
      expect((await createArticle(owner.cookieHeader, bad)).status).toBe(400)
    }
    const emptyPatch = await request(app).patch(`${ARTICLES_PATH}/${UNKNOWN_ID}`).set('Cookie', owner.cookieHeader).send({})
    expect(emptyPatch.status).toBe(400)
  })

  it('search returns only the caller business articles, best match first', async () => {
    const alpha = await createBusinessWithStaff('articles-search-alpha')
    const beta = await createBusinessWithStaff('articles-search-beta')
    await createArticle(alpha.owner.cookieHeader, { title: 'Shipping times', body: 'Delivery takes three days.' })
    await createArticle(alpha.owner.cookieHeader, { title: 'Returns', body: 'Shipping back is free for returns.' })
    await createArticle(alpha.owner.cookieHeader, { title: 'Opening hours', body: 'Nine to five.' })
    await createArticle(beta.owner.cookieHeader, { title: 'Beta shipping secrets', body: 'Only beta knows this shipping rule.' })

    const alphaSearch = await request(app).get(`${ARTICLES_PATH}?q=shipping`).set('Cookie', alpha.owner.cookieHeader)
    expect(alphaSearch.status).toBe(200)
    expect(alphaSearch.body.articles.map((article) => article.title)).toEqual(['Shipping times', 'Returns'])

    const betaSearch = await request(app).get(`${ARTICLES_PATH}?q=shipping`).set('Cookie', beta.owner.cookieHeader)
    expect(betaSearch.body.articles.map((article) => article.title)).toEqual(['Beta shipping secrets'])

    const alphaList = await request(app).get(ARTICLES_PATH).set('Cookie', alpha.owner.cookieHeader)
    expect(alphaList.body.articles).toHaveLength(3)
    expect(alphaList.body.articles[0]).toHaveProperty('bodyPreview')
    expect(alphaList.body.articles[0]).not.toHaveProperty('body')
  })

  it('handles odd search text without an error', async () => {
    const { owner } = await createBusinessWithStaff('articles-odd-search')
    const response = await request(app).get(`${ARTICLES_PATH}?q=${encodeURIComponent(`"unclosed & | ! ( :*`)}`).set('Cookie', owner.cookieHeader)
    expect(response.status).toBe(200)
    expect((await request(app).get(`${ARTICLES_PATH}?q=a&q=b`).set('Cookie', owner.cookieHeader)).status).toBe(400)
  })
})

describe('config snapshot cache', () => {
  it('evicts the least recently used entry', () => {
    const cache = createConfigSnapshotCache({ maximumEntries: 2 })
    cache.set('a', { businessId: 'x' })
    cache.set('b', { businessId: 'x' })
    cache.get('a')
    cache.set('c', { businessId: 'x' })
    expect(cache.get('b')).toBeUndefined()
    expect(cache.get('a')).toBeDefined()
    expect(cache.size).toBe(2)
  })

  it('serves the active version from the cache and picks up a new version with no invalidation', async () => {
    const { owner, businessId } = await createBusinessWithStaff('config-cache')
    configSnapshotCache.clear()

    const first = await getActiveConfigForBusiness({ businessId })
    expect(first.versionNumber).toBe(1)
    expect(configSnapshotCache.size).toBe(1)

    await request(app).put(SETTINGS_PATH).set('Cookie', owner.cookieHeader).send(VALID_SETTINGS)
    const second = await getActiveConfigForBusiness({ businessId })
    expect(second.versionNumber).toBe(2)
    expect(second.snapshot.settings.defaultMode).toBe('ai')
    // The old version is still cached and unchanged.
    expect(configSnapshotCache.get(first.id).version.snapshot.settings.defaultMode).toBe('human')
  })

  it('returns null for a business with no configuration', async () => {
    const businessResult = await pool.query(
      `INSERT INTO businesses (name, slug, widget_key) VALUES ('Bare', 'bare-config', 'wk_bare_config') RETURNING id`,
    )
    expect(await getActiveConfigForBusiness({ businessId: businessResult.rows[0].id })).toBeNull()
  })
})

describe('saving AI settings that someone else changed (#194)', () => {
  it('refuses a save based on settings that were saved again since, and writes nothing', async () => {
    const { owner, admin } = await createBusinessWithStaff('conflict')
    const loadedByOwner = (await request(app).get(SETTINGS_PATH).set('Cookie', owner.cookieHeader)).body.settings
    const loadedByAdmin = (await request(app).get(SETTINGS_PATH).set('Cookie', admin.cookieHeader)).body.settings

    const adminSave = await request(app)
      .put(SETTINGS_PATH)
      .set('Cookie', admin.cookieHeader)
      .send({ ...VALID_SETTINGS, brandVoiceGuidelines: 'Admin voice', baseUpdatedAt: loadedByAdmin.updatedAt })
    expect(adminSave.status).toBe(200)
    const versionsAfterAdmin = await listVersions(owner.cookieHeader)

    const ownerSave = await request(app)
      .put(SETTINGS_PATH)
      .set('Cookie', owner.cookieHeader)
      .send({ ...VALID_SETTINGS, brandVoiceGuidelines: 'Owner voice', baseUpdatedAt: loadedByOwner.updatedAt })

    expect(ownerSave.status).toBe(409)
    expect(ownerSave.body.error).toMatch(/Someone else saved the AI settings/)
    const current = (await request(app).get(SETTINGS_PATH).set('Cookie', owner.cookieHeader)).body.settings
    expect(current.brandVoiceGuidelines).toBe('Admin voice')
    expect(await listVersions(owner.cookieHeader)).toHaveLength(versionsAfterAdmin.length)
  })

  it('saves again from the reloaded settings, and without baseUpdatedAt as before', async () => {
    const { owner } = await createBusinessWithStaff('reload')
    const loaded = (await request(app).get(SETTINGS_PATH).set('Cookie', owner.cookieHeader)).body.settings

    const first = await request(app)
      .put(SETTINGS_PATH)
      .set('Cookie', owner.cookieHeader)
      .send({ ...VALID_SETTINGS, baseUpdatedAt: loaded.updatedAt })
    expect(first.status).toBe(200)
    const second = await request(app)
      .put(SETTINGS_PATH)
      .set('Cookie', owner.cookieHeader)
      .send({ ...VALID_SETTINGS, aiInstructions: 'Be brief.', baseUpdatedAt: first.body.settings.updatedAt })
    expect(second.status).toBe(200)
    expect((await request(app).put(SETTINGS_PATH).set('Cookie', owner.cookieHeader).send(VALID_SETTINGS)).status).toBe(200)
    expect(
      (await request(app).put(SETTINGS_PATH).set('Cookie', owner.cookieHeader).send({ ...VALID_SETTINGS, baseUpdatedAt: 'yesterday' }))
        .status,
    ).toBe(400)
  })
})
