import '../src/config/loadProjectEnvironmentFile.js'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

// Live MCP tests (npm run test:mcp-live): the real zenvyro server on the VM, through both transports.
//   remote   the URL in the committed .mcp.json (server "zenvyro"), through the Vercel /mcp rewrite
//            (or MCP_LIVE_URL, if set)
//   stdio    src/mcp/stdioServer.js started here, connected to the VM database with MCP_DATABASE_URL
// READ-ONLY: these tests only call the two lookup tools and check the shape of what comes back against the
// businesses that already exist. They write no data. (The remote server itself adds its normal request-log
// rows to mcp_requests, as it does for any caller.) Never part of `npm test` or CI.
const REPOSITORY_ROOT = fileURLToPath(new URL('../../', import.meta.url))
const STDIO_SERVER_PATH = fileURLToPath(new URL('../src/mcp/stdioServer.js', import.meta.url))
// MCP_LIVE_URL overrides the URL, for trying the tests against a local server before the VM is deployed.
const remoteUrl =
  process.env.MCP_LIVE_URL ?? JSON.parse(readFileSync(`${REPOSITORY_ROOT}.mcp.json`, 'utf8')).mcpServers.zenvyro.url

if (!process.env.MCP_DATABASE_URL) {
  throw new Error(
    'test:mcp-live needs MCP_DATABASE_URL (postgres://zenvyro_mcp:<password>@<vm host>:3333/<database>) ' +
      'for the stdio server.',
  )
}

const TRANSPORTS = {
  'remote (public /mcp URL)': () => new StreamableHTTPClientTransport(new URL(remoteUrl)),
  'stdio (zenvyro-local)': () =>
    new StdioClientTransport({
      command: process.execPath,
      args: [STDIO_SERVER_PATH],
      env: { PATH: process.env.PATH, MCP_DATABASE_URL: process.env.MCP_DATABASE_URL },
      stderr: 'ignore',
    }),
}

// Business names are not known in advance, so look for one with a common letter.
const COMMON_LETTERS = ['e', 'a', 'i', 'o', 'u']
const BUSINESS_HEADER_PATTERNS = [
  /^1\. .+/m,
  /^ {3}Slug: [a-z0-9-]+$/m,
  /^ {3}Signed up: \d{2}\/\d{2}\/\d{4}$/m,
  /^ {3}Config version: (\d+|none)$/m,
  /^ {3}Enabled rules: \d+$/m,
]

async function callText(client, name, input) {
  const result = await client.callTool({ name, arguments: input })
  expect(result.isError).toBeFalsy()
  return result.content[0].text
}

async function findExistingBusinessName(client) {
  for (const letter of COMMON_LETTERS) {
    const text = await callText(client, 'search_businesses', { query: letter })
    const firstLine = text.match(/^1\. (.+)$/m)
    if (firstLine) {
      return firstLine[1]
    }
  }
  throw new Error('No existing business found on the VM to check the response shape against.')
}

describe.each(Object.entries(TRANSPORTS))('zenvyro MCP, %s', (_label, createTransport) => {
  let client

  beforeAll(async () => {
    client = new Client({ name: 'zenvyro-live-test', version: '1.0.0' })
    await client.connect(createTransport())
  })

  afterAll(async () => {
    await client.close()
  })

  it('lists search_businesses and get_business_rules', async () => {
    const { tools } = await client.listTools()
    expect(tools.map((tool) => tool.name).sort()).toEqual(['get_business_rules', 'search_businesses'])
  })

  it('search_businesses returns the business fields of an existing business', async () => {
    const businessName = await findExistingBusinessName(client)
    const text = await callText(client, 'search_businesses', { query: businessName })
    for (const pattern of BUSINESS_HEADER_PATTERNS) {
      expect(text).toMatch(pattern)
    }
    expect(text).toContain(businessName)
  })

  it('get_business_rules returns the business fields and only enabled rules', async () => {
    const businessName = await findExistingBusinessName(client)
    const text = await callText(client, 'get_business_rules', { name: businessName })
    for (const pattern of BUSINESS_HEADER_PATTERNS) {
      expect(text).toMatch(pattern)
    }
    const enabledRuleCount = Number(text.match(/^ {3}Enabled rules: (\d+)$/m)[1])
    const printedRuleCount = (text.match(/^ {3}Rule \d+ \[(low|medium|high|critical)\] /gm) ?? []).length
    expect(printedRuleCount).toBeGreaterThanOrEqual(Math.min(enabledRuleCount, 1))
    if (enabledRuleCount === 0) {
      expect(text).toContain('This business has no enabled rules.')
    }
  })

  it('returns a normal "no business found" message for an unknown name', async () => {
    const text = await callText(client, 'get_business_rules', { name: 'zz-no-such-business-zz' })
    expect(text).toContain('No business found matching "zz-no-such-business-zz"')
  })
})

describe('both transports agree', () => {
  it('return the same rules for the same business', async () => {
    const texts = []
    for (const createTransport of Object.values(TRANSPORTS)) {
      const client = new Client({ name: 'zenvyro-live-test', version: '1.0.0' })
      await client.connect(createTransport())
      try {
        const businessName = await findExistingBusinessName(client)
        texts.push(await callText(client, 'get_business_rules', { name: businessName }))
      } finally {
        await client.close()
      }
    }
    expect(texts[0]).toBe(texts[1])
  })
})
