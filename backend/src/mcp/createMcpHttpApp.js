import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import express from 'express'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { createMcpServer } from './createMcpServer.js'
import { createRateLimiter } from './rateLimiter.js'

export const MCP_REQUESTS_PER_MINUTE = 60

function hashKey(key) {
  return createHash('sha256').update(key).digest()
}

// Compares keys in constant time, so response timing does not leak how much of a guess was right.
function isSameKey(givenKey, expectedKey) {
  return typeof givenKey === 'string' && timingSafeEqual(hashKey(givenKey), hashKey(expectedKey))
}

// The caller's IP, from x-forwarded-for (the first address, set by the Vercel proxy). Known gap: port 4100
// can be called directly, so the header can be faked (issue #126). Falls back to the socket address.
function callerIpAddress(request) {
  const forwardedFor = request.headers['x-forwarded-for']
  const firstAddress = (Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor)?.split(',')[0]?.trim()
  return firstAddress || request.socket.remoteAddress || 'unknown'
}

// The remote, public MCP endpoint: Streamable HTTP in stateless mode with JSON responses, so there are no
// long-lived streams and it works behind the Vercel proxy. Every request goes through, in this order:
//   1. the shared public key in the URL (/mcp/<key>)
//   2. the rate limit per IP
//   3. the request log (mcp_requests), with a keyed hash of the IP instead of the IP
//   database    anything with query(text, values), connected as the read-only role
//   publicKey   the shared key; rotating it means changing the variable and redeploying
//   ipHashSecret  secret key for hashing IPs before they are logged
export function createMcpHttpApp({ database, publicKey, ipHashSecret, rateLimiter, logError = console.error }) {
  if (!publicKey) {
    throw new Error('createMcpHttpApp needs a publicKey.')
  }
  if (!ipHashSecret) {
    throw new Error('createMcpHttpApp needs an ipHashSecret.')
  }
  const limiter =
    rateLimiter ?? createRateLimiter({ maximumRequests: MCP_REQUESTS_PER_MINUTE, windowMilliseconds: 60_000 })

  // A failed log write must never break the answer the caller is waiting for.
  // The IP itself is never stored (GDPR, issue #123): only a keyed hash, so the same caller gives the same
  // value but the address cannot be read back from the table.
  async function writeLogRow({ tool, query, ipAddress, resultCount }) {
    try {
      const ipHash = createHmac('sha256', ipHashSecret).update(ipAddress).digest('hex')
      await database.query(
        `INSERT INTO mcp_requests (tool, query, ip_hash, result_count) VALUES ($1, $2, $3, $4)`,
        [tool, query, ipHash, resultCount],
      )
    } catch (error) {
      logError(`mcp: could not write the request log: ${error.message}`)
    }
  }

  const app = express()
  app.disable('x-powered-by')

  app.all('/mcp{/:key}', express.json({ limit: '100kb' }), async (request, response) => {
    // 1. key
    if (!isSameKey(request.params.key, publicKey)) {
      return response.status(401).json({ error: 'Missing or invalid key.' })
    }
    if (request.method !== 'POST') {
      return response.status(405).set('Allow', 'POST').json({ error: 'Only POST is supported.' })
    }

    // 2. rate limit
    const ipAddress = callerIpAddress(request)
    const limit = limiter.consume(ipAddress)
    if (!limit.allowed) {
      return response
        .status(429)
        .set('Retry-After', String(limit.retryAfterSeconds))
        .json({ error: `Rate limit exceeded: ${MCP_REQUESTS_PER_MINUTE} requests per minute. Try again later.` })
    }

    // 3. log. A tool call is logged when it finishes (tool, query, result count); any other request
    // (initialize, tools/list, ...) is logged now under its JSON-RPC method name.
    const messages = Array.isArray(request.body) ? request.body : [request.body]
    for (const message of messages) {
      if (message?.method !== 'tools/call') {
        await writeLogRow({ tool: String(message?.method ?? 'unknown').slice(0, 100), query: '', ipAddress, resultCount: 0 })
      }
    }

    const server = createMcpServer({
      database,
      onToolCall: ({ tool, query, resultCount }) => writeLogRow({ tool, query, ipAddress, resultCount }),
    })
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    response.on('close', () => {
      transport.close().catch(() => {})
      server.close().catch(() => {})
    })
    try {
      await server.connect(transport)
      await transport.handleRequest(request, response, request.body)
    } catch (error) {
      logError(`mcp: request failed: ${error.message}`)
      if (!response.headersSent) {
        response.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error.' }, id: null })
      }
    }
  })

  // Anything else (a bad path, malformed JSON) gets a plain JSON error.
  app.use((_request, response) => response.status(404).json({ error: 'Not found.' }))
  app.use((error, _request, response, _next) => {
    const status = error.status ?? 500
    response.status(status).json({ error: status === 400 ? 'Invalid request body.' : 'Internal server error.' })
  })

  return app
}
