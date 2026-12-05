import { pool } from '../src/db/databasePool.js'
import { findBusinessesByName } from '../src/mcp/businessRulesQueries.js'
import {
  prepareTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
} from './helpers/databaseTestHelper.js'

// The MCP lookup against the real test database: partial case-insensitive matching, the cap of 5, and
// reading rules from the active config snapshot.

async function createBusiness(name, slug) {
  const result = await pool.query(
    `INSERT INTO businesses (name, slug, widget_key) VALUES ($1, $2, $3) RETURNING id`,
    [name, slug, `wk_${slug}`],
  )
  return result.rows[0].id
}

async function activateSnapshot(businessId, versionNumber, snapshot) {
  const version = await pool.query(
    `INSERT INTO business_config_versions (business_id, version_number, snapshot)
     VALUES ($1, $2, $3) RETURNING id`,
    [businessId, versionNumber, JSON.stringify(snapshot)],
  )
  await pool.query(`UPDATE businesses SET active_config_version_id = $1 WHERE id = $2`, [version.rows[0].id, businessId])
}

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
})

afterAll(async () => {
  await closeTestDatabase()
})

describe('findBusinessesByName against the database', () => {
  it('matches part of a name, ignoring case', async () => {
    await createBusiness('Acme Ltd', 'acme-ltd')
    await createBusiness('Acme Plumbing', 'acme-plumbing')
    await createBusiness('Other Co', 'other-co')
    const { businesses } = await findBusinessesByName(pool, 'ACME')
    expect(businesses.map((business) => business.name)).toEqual(['Acme Ltd', 'Acme Plumbing'])
    const partial = await findBusinessesByName(pool, 'lumb')
    expect(partial.businesses.map((business) => business.name)).toEqual(['Acme Plumbing'])
  })

  it('treats % and _ in the search text literally', async () => {
    await createBusiness('Acme Ltd', 'acme-ltd')
    await createBusiness('50%_Off Shop', 'off-shop')
    expect((await findBusinessesByName(pool, '%')).businesses.map((business) => business.name)).toEqual(['50%_Off Shop'])
    expect((await findBusinessesByName(pool, 'a_me')).businesses).toEqual([])
  })

  it('returns no businesses when nothing matches', async () => {
    await createBusiness('Acme Ltd', 'acme-ltd')
    expect(await findBusinessesByName(pool, 'nothing')).toEqual({ businesses: [], extraMatchCount: 0 })
  })

  it('caps the result at 5 and counts the rest, putting an exact name match first', async () => {
    for (const letter of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) {
      await createBusiness(`Shop ${letter}`, `shop-${letter}`)
    }
    await createBusiness('Shop', 'shop-exact')
    const result = await findBusinessesByName(pool, 'shop')
    expect(result.businesses).toHaveLength(5)
    expect(result.extraMatchCount).toBe(3)
    expect(result.businesses[0].slug).toBe('shop-exact')
  })

  it('returns businesses with the same name, told apart by slug', async () => {
    await createBusiness('Twin Co', 'twin-co-1')
    await createBusiness('Twin Co', 'twin-co-2')
    const { businesses } = await findBusinessesByName(pool, 'twin')
    expect(businesses.map((business) => business.slug)).toEqual(['twin-co-1', 'twin-co-2'])
  })

  it('reads the enabled rules from the active snapshot only', async () => {
    const businessId = await createBusiness('Acme Ltd', 'acme-ltd')
    await activateSnapshot(businessId, 1, {
      settings: {},
      rules: [{ id: '1', title: 'Old version rule', description: 'x', severity: 'low', isEnabled: true }],
    })
    await activateSnapshot(businessId, 2, {
      settings: {},
      rules: [
        { id: '1', title: 'Be polite', description: 'Always greet.', severity: 'medium', isEnabled: true },
        { id: '2', title: 'Disabled', description: 'Off.', severity: 'high', isEnabled: false },
      ],
    })
    const { businesses } = await findBusinessesByName(pool, 'acme')
    expect(businesses[0].configVersion).toBe(2)
    expect(businesses[0].enabledRuleCount).toBe(1)
    expect(businesses[0].rules).toEqual([{ title: 'Be polite', description: 'Always greet.', severity: 'medium' }])
  })

  it('handles a business with no active config version', async () => {
    await createBusiness('Fresh Co', 'fresh-co')
    await pool.query(`UPDATE businesses SET active_config_version_id = NULL WHERE slug = 'fresh-co'`)
    const { businesses } = await findBusinessesByName(pool, 'fresh')
    expect(businesses[0]).toMatchObject({ name: 'Fresh Co', configVersion: null, enabledRuleCount: 0, rules: [] })
  })
})
