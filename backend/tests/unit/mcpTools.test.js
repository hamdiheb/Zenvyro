import { jest } from '@jest/globals'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { findBusinessesByName } from '../../src/mcp/businessRulesQueries.js'
import { createMcpServer } from '../../src/mcp/createMcpServer.js'

// Mocked database: these tests cover filtering, output shape and the messages. Matching and the cap of 5
// run in SQL, so tests/mcpBusinessLookup.test.js covers them against the real test database.

function row({ name = 'Acme Ltd', slug = 'acme-ltd', version = 3, rules = [], total = 1, snapshot } = {}) {
  return {
    name,
    slug,
    created_at: new Date('2026-03-15T10:00:00Z'),
    version_number: version,
    snapshot: snapshot === undefined ? { settings: {}, rules } : snapshot,
    total_matches: String(total),
  }
}

const RULES = [
  { id: 'a', title: 'No refunds', description: 'Never promise a refund.', severity: 'high', isEnabled: true },
  { id: 'b', title: 'Old rule', description: 'Switched off.', severity: 'low', isEnabled: false },
  { id: 'c', title: 'Be brief', description: 'Keep answers short.', severity: 'medium', isEnabled: true },
]

function databaseReturning(rows) {
  return { query: jest.fn(async () => ({ rows })) }
}

describe('findBusinessesByName', () => {
  it('returns only enabled rules with title, description and severity', async () => {
    const { businesses } = await findBusinessesByName(databaseReturning([row({ rules: RULES })]), 'acme')
    expect(businesses).toHaveLength(1)
    expect(businesses[0]).toEqual({
      name: 'Acme Ltd',
      slug: 'acme-ltd',
      signedUpAt: new Date('2026-03-15T10:00:00Z'),
      configVersion: 3,
      enabledRuleCount: 2,
      rules: [
        { title: 'No refunds', description: 'Never promise a refund.', severity: 'high' },
        { title: 'Be brief', description: 'Keep answers short.', severity: 'medium' },
      ],
    })
  })

  it('handles a business with no active config version: zero rules, no crash', async () => {
    const database = databaseReturning([row({ version: null, snapshot: null })])
    const { businesses } = await findBusinessesByName(database, 'acme')
    expect(businesses[0]).toMatchObject({ configVersion: null, enabledRuleCount: 0, rules: [] })
  })

  it('passes a partial, case-insensitive pattern and escapes LIKE wildcards', async () => {
    const database = databaseReturning([])
    await findBusinessesByName(database, '  50%_off\\  ')
    const [sql, values] = database.query.mock.calls[0]
    expect(sql).toContain('ILIKE')
    expect(values).toEqual(['%50\\%\\_off\\\\%', '50%_off\\', 5])
  })

  it('does not query for a blank name', async () => {
    const database = databaseReturning([])
    expect(await findBusinessesByName(database, '   ')).toEqual({ businesses: [], extraMatchCount: 0 })
    expect(database.query).not.toHaveBeenCalled()
  })

  it('reports how many matches were left out of the cap', async () => {
    const rows = ['A', 'B', 'C', 'D', 'E'].map((letter) => row({ name: `Acme ${letter}`, total: 8 }))
    const result = await findBusinessesByName(databaseReturning(rows), 'acme')
    expect(result.businesses).toHaveLength(5)
    expect(result.extraMatchCount).toBe(3)
  })
})

describe('zenvyro MCP tools', () => {
  async function connect(database, onToolCall) {
    const server = createMcpServer({ database, onToolCall })
    const client = new Client({ name: 'test-client', version: '1.0.0' })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
    return { client, server }
  }

  it('lists search_businesses and get_business_rules under the name zenvyro', async () => {
    const { client } = await connect(databaseReturning([]))
    expect(client.getServerVersion().name).toBe('zenvyro')
    const { tools } = await client.listTools()
    expect(tools.map((tool) => tool.name).sort()).toEqual(['get_business_rules', 'search_businesses'])
  })

  it('search_businesses prints business fields and the refine note', async () => {
    const rows = ['A', 'B', 'C', 'D', 'E'].map((letter) => row({ name: `Acme ${letter}`, slug: `acme-${letter}`, total: 7 }))
    const { client } = await connect(databaseReturning(rows))
    const result = await client.callTool({ name: 'search_businesses', arguments: { query: 'acme' } })
    const text = result.content[0].text
    expect(result.isError).toBeFalsy()
    expect(text).toContain('1. Acme A')
    expect(text).toContain('Slug: acme-A')
    expect(text).toContain('Signed up: 15/03/2026')
    expect(text).toContain('Config version: 3')
    expect(text).toContain('Enabled rules: 0')
    expect(text).toContain('2 more matched, refine your search.')
  })

  it('get_business_rules prints the enabled rules only', async () => {
    const { client } = await connect(databaseReturning([row({ rules: RULES })]))
    const result = await client.callTool({ name: 'get_business_rules', arguments: { name: 'acme' } })
    const text = result.content[0].text
    expect(text).toContain('Enabled rules: 2')
    expect(text).toContain('[high] No refunds')
    expect(text).toContain('Never promise a refund.')
    expect(text).toContain('[medium] Be brief')
    expect(text).not.toContain('Old rule')
    expect(text).not.toContain('more matched')
  })

  it.each([
    ['search_businesses', { query: 'zzz' }],
    ['get_business_rules', { name: 'zzz' }],
  ])('%s returns a normal "no business found" result, not an error', async (toolName, input) => {
    const { client } = await connect(databaseReturning([]))
    const result = await client.callTool({ name: toolName, arguments: input })
    expect(result.isError).toBeFalsy()
    expect(result.content[0].text).toContain('No business found matching "zzz"')
  })

  it('rejects a blank search text as an input error', async () => {
    const database = databaseReturning([])
    const { client } = await connect(database)
    const result = await client.callTool({ name: 'search_businesses', arguments: { query: '   ' } })
    expect(result.isError).toBe(true)
    expect(database.query).not.toHaveBeenCalled()
  })

  it('reports each call to onToolCall with tool, query and result count', async () => {
    const onToolCall = jest.fn(async () => {})
    const { client } = await connect(databaseReturning([row(), row({ name: 'Acme Plumbing', slug: 'acme-plumbing' })]), onToolCall)
    await client.callTool({ name: 'get_business_rules', arguments: { name: ' acme ' } })
    expect(onToolCall).toHaveBeenCalledWith({ tool: 'get_business_rules', query: 'acme', resultCount: 2 })
  })
})
