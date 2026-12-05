// HTTP entry point of the Zenvyro MCP server: the public, remote endpoint (docs/mcp/README.md).
// Runs as its own container on port 4100. Environment:
//   MCP_DATABASE_URL  database URL for the read-only role (migration 012)
//   MCP_PUBLIC_KEY    the shared key callers put in the URL (/mcp/<key>); rotate it by changing this and redeploying
//   MCP_PORT          optional, defaults to 4100
import { Pool } from 'pg'
import { createMcpHttpApp } from './createMcpHttpApp.js'

const DEFAULT_PORT = 4100

const missingVariables = ['MCP_DATABASE_URL', 'MCP_PUBLIC_KEY'].filter((name) => !process.env[name])
if (missingVariables.length > 0) {
  console.error(`zenvyro mcp: missing environment variable(s): ${missingVariables.join(', ')}.`)
  process.exit(1)
}

const pool = new Pool({ connectionString: process.env.MCP_DATABASE_URL })
pool.on('error', (error) => console.error(`zenvyro mcp: database connection error: ${error.message}`))

const app = createMcpHttpApp({ database: pool, publicKey: process.env.MCP_PUBLIC_KEY })
const port = Number(process.env.MCP_PORT ?? DEFAULT_PORT)
const httpServer = app.listen(port, () => console.log(`zenvyro mcp: listening on port ${port}`))

function shutDown() {
  httpServer.close(() => pool.end().finally(() => process.exit(0)))
}
process.on('SIGINT', shutDown)
process.on('SIGTERM', shutDown)
