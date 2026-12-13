// stdio entry point of the Zenvyro MCP server, for the dev team (docs/mcp/README.md).
// Claude Code starts it as a child process and talks to it over stdin and stdout, so nothing else may
// ever be written to stdout: diagnostics go to stderr.
//
// It connects as the read-only role (migration 012) to the database named in MCP_DATABASE_URL, for example
//   postgres://zenvyro_mcp:<password>@35.184.116.158:3333/<database>
// The URL is read from the environment only, so no password is committed.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { Pool } from 'pg'
import { createMcpServer } from './createMcpServer.js'

const DATABASE_URL_VARIABLE = 'MCP_DATABASE_URL'

const databaseUrl = process.env[DATABASE_URL_VARIABLE]
if (!databaseUrl) {
  console.error(
    `zenvyro-local: ${DATABASE_URL_VARIABLE} is not set. Set it to the read-only database URL ` +
      '(postgres://zenvyro_mcp:<password>@<host>:<port>/<database>) and start the server again.',
  )
  process.exit(1)
}

const pool = new Pool({ connectionString: databaseUrl })
// A lost connection must not crash the server: the next tool call opens a new one.
pool.on('error', (error) => console.error(`zenvyro-local: database connection error: ${error.message}`))

const server = createMcpServer({ database: pool })

async function shutDown() {
  await pool.end().catch(() => {})
  process.exit(0)
}
process.on('SIGINT', shutDown)
process.on('SIGTERM', shutDown)
process.stdin.on('close', shutDown)

await server.connect(new StdioServerTransport())
console.error('zenvyro-local: ready on stdio')
