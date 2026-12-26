import { createHmac } from 'node:crypto'
import { jest } from '@jest/globals'
import request from 'supertest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createMcpHttpApp } from '../../src/mcp/createMcpHttpApp.js'
import { createRateLimiter } from '../../src/mcp/rateLimiter.js'

const KEY = 'test-public-key'
const IP_HASH_SECRET = 'test-ip-hash-secret'
const hashOf = (ipAddress) => createHmac('sha256', IP_HASH_SECRET).update(ipAddress).digest('hex')
const MCP_HEADERS = { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' }
const LIST_TOOLS = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }

// Mocked database: lookups return one business, inserts into mcp_requests are recorded.
function createFakeDatabase({ failLogWrites = false } = {}) {
  const logRows = []
  const query = jest.fn(async (sql, values) => {
    if (sql.includes('INSERT INTO mcp_requests')) {
      if (failLogWrites) {
        throw new Error('log table unavailable')
      }
      const [tool, queryText, ipHash, resultCount] = values
      logRows.push({ tool, query: queryText, ipHash, resultCount })
      return { rows: [] }
    }
    return {
      rows: [
        {
          name: 'Acme Ltd',
          slug: 'acme-ltd',
          created_at: new Date('2026-03-15T10:00:00Z'),
          version_number: 1,
          snapshot: { rules: [{ title: 'Be brief', description: 'Short.', severity: 'low', isEnabled: true }] },
          total_matches: '1',
        },
      ],
    }
  })
  return { query, logRows }
}

function buildApp(options = {}) {
  const database = options.database ?? createFakeDatabase()
  const app = createMcpHttpApp({ database, publicKey: KEY, ipHashSecret: IP_HASH_SECRET, logError: () => {}, ...options.app })
  return { app, database }
}

describe('key check', () => {
  it.each([
    ['a wrong key', `/mcp/wrong-key`],
    ['no key', `/mcp`],
    ['an empty key', `/mcp/`],
  ])('rejects %s with 401 and logs nothing', async (_label, path) => {
    const { app, database } = buildApp()
    const response = await request(app).post(path).set(MCP_HEADERS).send(LIST_TOOLS)
    expect(response.status).toBe(401)
    expect(database.logRows).toEqual([])
  })

  it('does not run the rate limiter for a wrong key', async () => {
    const consume = jest.fn(() => ({ allowed: true }))
    const { app } = buildApp({ app: { rateLimiter: { consume } } })
    await request(app).post('/mcp/wrong').set(MCP_HEADERS).send(LIST_TOOLS)
    expect(consume).not.toHaveBeenCalled()
  })

  it('refuses to start without a key', () => {
    expect(() => createMcpHttpApp({ database: createFakeDatabase(), publicKey: '', ipHashSecret: 'x' })).toThrow('publicKey')
  })

  it('refuses to start without an IP hash secret', () => {
    expect(() => createMcpHttpApp({ database: createFakeDatabase(), publicKey: KEY })).toThrow('ipHashSecret')
  })

  it('accepts only POST, with the right key', async () => {
    const { app } = buildApp()
    const response = await request(app).get(`/mcp/${KEY}`)
    expect(response.status).toBe(405)
  })
})

describe('rate limit', () => {
  function appWithClock() {
    const clock = { time: 1_000_000 }
    const rateLimiter = createRateLimiter({ maximumRequests: 60, windowMilliseconds: 60_000, now: () => clock.time })
    return { ...buildApp({ app: { rateLimiter } }), clock }
  }
  const post = (app, ipAddress) =>
    request(app).post(`/mcp/${KEY}`).set(MCP_HEADERS).set('X-Forwarded-For', ipAddress).send(LIST_TOOLS)

  it('rejects the 61st request within a minute from one IP, and leaves other IPs alone', async () => {
    const { app } = appWithClock()
    for (let count = 1; count <= 60; count += 1) {
      expect((await post(app, '203.0.113.1')).status).toBe(200)
    }
    const blocked = await post(app, '203.0.113.1')
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1)
    expect((await post(app, '203.0.113.2')).status).toBe(200)
  })

  it('lets the IP back in once the minute has passed', async () => {
    const { app, clock } = appWithClock()
    for (let count = 1; count <= 60; count += 1) {
      await post(app, '203.0.113.1')
    }
    expect((await post(app, '203.0.113.1')).status).toBe(429)
    clock.time += 60_001
    expect((await post(app, '203.0.113.1')).status).toBe(200)
  })

  it('does not write a log row for a rejected request', async () => {
    const { app, database } = appWithClock()
    for (let count = 1; count <= 61; count += 1) {
      await post(app, '203.0.113.1')
    }
    expect(database.logRows).toHaveLength(60)
  })

  it('uses the first address of x-forwarded-for', async () => {
    const { app, database } = buildApp()
    await post(app, '203.0.113.9, 10.0.0.1')
    expect(database.logRows[0].ipHash).toBe(hashOf('203.0.113.9'))
  })
})

describe('request log', () => {
  it('never stores the IP address itself, and the same IP always gives the same hash', async () => {
    const { app, database } = buildApp()
    const send = (ipAddress) =>
      request(app).post(`/mcp/${KEY}`).set(MCP_HEADERS).set('X-Forwarded-For', ipAddress).send(LIST_TOOLS)
    await send('203.0.113.5')
    await send('203.0.113.5')
    await send('203.0.113.6')
    const hashes = database.logRows.map((row) => row.ipHash)
    expect(hashes[0]).toBe(hashes[1])
    expect(hashes[0]).not.toBe(hashes[2])
    expect(hashes[0]).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(database.query.mock.calls)).not.toContain('203.0.113')
  })

  it('writes one row for each accepted tool call, with tool, query, ip hash and result count', async () => {
    const { app, database } = buildApp()
    const response = await request(app)
      .post(`/mcp/${KEY}`)
      .set(MCP_HEADERS)
      .set('X-Forwarded-For', '203.0.113.5')
      .send({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'search_businesses', arguments: { query: 'acme' } },
      })
    expect(response.status).toBe(200)
    expect(database.logRows).toEqual([{ tool: 'search_businesses', query: 'acme', ipHash: hashOf('203.0.113.5'), resultCount: 1 }])
  })

  it('writes one row for other requests, under the method name', async () => {
    const { app, database } = buildApp()
    await request(app).post(`/mcp/${KEY}`).set(MCP_HEADERS).set('X-Forwarded-For', '203.0.113.5').send(LIST_TOOLS)
    expect(database.logRows).toEqual([{ tool: 'tools/list', query: '', ipHash: hashOf('203.0.113.5'), resultCount: 0 }])
  })

  it('still answers when the log write fails', async () => {
    const { app } = buildApp({ database: createFakeDatabase({ failLogWrites: true }) })
    const response = await request(app).post(`/mcp/${KEY}`).set(MCP_HEADERS).send(LIST_TOOLS)
    expect(response.status).toBe(200)
    expect(response.body.result.tools).toHaveLength(2)
  })
})

describe('responses', () => {
  it('are plain JSON, not an event stream', async () => {
    const { app } = buildApp()
    const response = await request(app).post(`/mcp/${KEY}`).set(MCP_HEADERS).send(LIST_TOOLS)
    expect(response.headers['content-type']).toMatch(/^application\/json/)
    expect(response.headers['mcp-session-id']).toBeUndefined()
  })

  it('work end to end with the MCP client over HTTP', async () => {
    const { app, database } = buildApp()
    const listener = await new Promise((resolve) => {
      const started = app.listen(0, '127.0.0.1', () => resolve(started))
    })
    const client = new Client({ name: 'test-client', version: '1.0.0' })
    try {
      const url = new URL(`http://127.0.0.1:${listener.address().port}/mcp/${KEY}`)
      await client.connect(new StreamableHTTPClientTransport(url))
      const { tools } = await client.listTools()
      expect(tools.map((tool) => tool.name).sort()).toEqual(['get_business_rules', 'search_businesses'])
      const result = await client.callTool({ name: 'get_business_rules', arguments: { name: 'acme' } })
      expect(result.content[0].text).toContain('[low] Be brief')
      expect(database.logRows.map((row) => row.tool)).toContain('get_business_rules')
    } finally {
      await client.close()
      await new Promise((resolve) => listener.close(resolve))
    }
  })

  it('return a JSON error for a malformed body', async () => {
    const { app } = buildApp()
    const response = await request(app).post(`/mcp/${KEY}`).set(MCP_HEADERS).send('{not json')
    expect(response.status).toBe(400)
    expect(response.body).toEqual({ error: 'Invalid request body.' })
  })
})
