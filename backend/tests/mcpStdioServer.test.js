import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { pool } from '../src/db/databasePool.js'
import {
  prepareTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
} from './helpers/databaseTestHelper.js'

// Starts the real stdio entry point as a child process, the way Claude Code does.
const STDIO_SERVER_PATH = fileURLToPath(new URL('../src/mcp/stdioServer.js', import.meta.url))

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
})

afterAll(async () => {
  await closeTestDatabase()
})

describe('zenvyro-local stdio server', () => {
  it('lists both tools and answers a lookup from the database', async () => {
    await pool.query(`INSERT INTO businesses (name, slug, widget_key) VALUES ('Acme Ltd', 'acme-ltd', 'wk_acme')`)
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [STDIO_SERVER_PATH],
      env: { PATH: process.env.PATH, MCP_DATABASE_URL: process.env.TEST_DATABASE_URL },
      stderr: 'ignore',
    })
    const client = new Client({ name: 'test-client', version: '1.0.0' })
    try {
      await client.connect(transport)
      const { tools } = await client.listTools()
      expect(tools.map((tool) => tool.name).sort()).toEqual(['get_business_rules', 'search_businesses'])

      const result = await client.callTool({ name: 'search_businesses', arguments: { query: 'acme' } })
      expect(result.content[0].text).toContain('1. Acme Ltd')
      expect(result.content[0].text).toContain('Config version: none')
    } finally {
      await client.close()
    }
  })

  it('fails with a clear message when MCP_DATABASE_URL is missing', async () => {
    const child = spawn(process.execPath, [STDIO_SERVER_PATH], {
      env: { PATH: process.env.PATH },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let standardOutput = ''
    let standardError = ''
    child.stdout.on('data', (chunk) => (standardOutput += chunk))
    child.stderr.on('data', (chunk) => (standardError += chunk))
    const exitCode = await new Promise((resolve) => child.on('close', resolve))

    expect(exitCode).toBe(1)
    expect(standardError).toContain('MCP_DATABASE_URL is not set')
    expect(standardOutput).toBe('')
  })
})
