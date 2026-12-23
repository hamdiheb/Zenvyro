# Zenvyro MCP server: plan

Status: **built** (code on the `mcp/doc` branch, issues #116 to #121). Agreed on 05/12/2026. Not yet deployed to the VM: see [Deploying on the VM](#deploying-on-the-vm).

The `zenvyro` MCP server lets AI agents (Claude Code) look up the business rules of any business registered on Zenvyro, by business name.

## Decisions

| Topic | Decision |
|---|---|
| Client | Claude Code |
| Access | Public: any caller can read any business's rules |
| Business consent | Every business's enabled rules are always public. No opt-in, no notice changes for now |
| Rules returned | Enabled rules only, read from the business's active config snapshot (`businesses.active_config_version_id`) |
| Rule fields | Title, description, severity |
| Business fields | Name, slug, signup date (`businesses.created_at`), active config version number, enabled rule count |
| Name matching | Partial, case-insensitive (`'acme'` matches `Acme Ltd` and `Acme Plumbing`) |
| Many matches | At most 5 businesses per call, plus "X more matched, refine your search" |
| Same name | Return all matches, each labelled with its business fields so they can be told apart |
| Transports | stdio (dev team) and remote Streamable HTTP (public) |
| Remote auth | One shared public key, placed in the URL, read from an env variable, rotated by redeploy |
| Rate limit | 60 requests per minute per IP |
| Logging | Every remote request stored in the database with a keyed hash of the IP (never the IP), kept forever for now |
| Database user | Separate read-only Postgres role |
| Language | English only for tool descriptions and errors |
| Server name | `zenvyro` |

## Tools

### `search_businesses`

- Input: `query` (string).
- Output: up to 5 businesses whose name contains `query`, each with name, slug, signup date, config version and rule count. When more match, a note with the extra count and a request to refine the search.

### `get_business_rules`

- Input: `name` (string).
- Matching and cap: same as `search_businesses`.
- Output: for each matching business, its business fields and its enabled rules (title, description, severity).
- No match: a clear "no business found" message, not an error.

## Connecting from Claude Code

You need Node 20 or newer, and the backend dependencies installed once: `cd backend && npm install`. Open the repo root in Claude Code. The committed [`.mcp.json`](../../.mcp.json) declares two servers; Claude Code asks you to approve project servers the first time.

| Server | What it is | What you set |
|---|---|---|
| `zenvyro` | Remote server through the public URL. Anyone with the repo can use it. | Nothing. The URL and the public key are already in `.mcp.json`. |
| `zenvyro-local` | stdio server on your machine, reading the VM database directly. | `MCP_DATABASE_URL` in your shell **before** starting Claude Code. |

For `zenvyro-local`, set the read-only database URL (ask the team for the `zenvyro_mcp` password, never commit it):

```
export MCP_DATABASE_URL='postgres://zenvyro_mcp:<password>@35.184.116.158:3333/<database>'
```

Check it worked: run `/mcp` in Claude Code (or `claude mcp list` in a terminal). Both servers should show as connected, with the tools `search_businesses` and `get_business_rules`. Then ask, for example, "What are the rules of a business called Acme?".

If something fails:

- `zenvyro-local` exits with "MCP_DATABASE_URL is not set": set the variable and restart Claude Code.
- `zenvyro-local` cannot connect: check the password, and that port 3333 on the VM is reachable from your network.
- `zenvyro` cannot connect: the remote service may not be deployed yet (see below), or the key in `.mcp.json` no longer matches the VM's `MCP_PUBLIC_KEY`. A wrong key answers `401`, too many requests answer `429`.

You can also start the servers by hand: `npm run mcp:stdio` and `npm run mcp:http` (in `backend/`).

## Deploying on the VM

One-time setup for the remote server:

1. Run the migrations (`docker compose up` does this through the `migrate` service). Migration `012` creates the `zenvyro_mcp` role **without a login**.
2. Give the role a password, once, as the database owner: `ALTER ROLE zenvyro_mcp WITH LOGIN PASSWORD '<password>';`
3. In the VM's `.env`, set `MCP_DATABASE_PASSWORD` (the same password; URL-encode special characters) and `MCP_PUBLIC_KEY` (the same key as in the `.mcp.json` URL) and `MCP_IP_HASH_SECRET` (make one with `openssl rand -hex 32`, keep it stable). See `.env.example`.
4. Start the service: `docker compose up -d --build mcp`.
5. Open port 4100 on the VM firewall, and deploy the frontend so Vercel picks up the `/mcp` rewrite in `frontend/vercel.json`.
6. Check it: `curl -s -o /dev/null -w "%{http_code}\n" -X POST -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' https://<vercel-domain>/mcp/<key>` should print `200`, and the same call with a wrong key should print `401`. Then run `npm run test:mcp-live` in `backend/` (needs `MCP_DATABASE_URL`).

## Rotating the public key

Rotate it when the key leaks or someone who knew it leaves. It takes a redeploy of the `mcp` service and one commit.

1. Make a new key: `openssl rand -hex 24`.
2. On the VM, change `MCP_PUBLIC_KEY` in `.env` to the new key.
3. Recreate the service so it reads the new value: `docker compose up -d mcp` (no rebuild needed).
4. In the repo, replace the old key in the `zenvyro` URL in `.mcp.json`, and merge that change through a PR. Everyone pulls it.
5. Check: the old key now answers `401` and the new key answers `200` (same `curl` as in step 6 above).

Between steps 3 and 4 the committed URL is stale, so do them close together. Rotating the database password is a separate job: change it with `ALTER ROLE`, update `MCP_DATABASE_PASSWORD` on the VM and recreate the service, and tell the team to update their `MCP_DATABASE_URL`.

These steps were tried on 05/12/2026 against a local copy of the server (old key `200` then `401`, new key `401` then `200` after a restart). They have **not** been tried on the VM yet, because the service is not deployed there.

## Architecture

```
Claude Code
  |-- zenvyro-local (stdio) ---------------------------> Postgres on VM :3333
  |
  '-- zenvyro (HTTP) --> https://<vercel-domain>/mcp/<key>
                             | Vercel rewrite
                             v
                         Cloudflare -> VM proxy :8443 -> MCP container :4100 --> Postgres on VM
```

- **Code:** new folder `backend/src/mcp/`, with one shared query layer and two entry points, stdio and HTTP. Both register the same tools. New dependency: `@modelcontextprotocol/sdk`.
- **Data:** reads `businesses` and `business_config_versions` only. Rules come from the active snapshot, so the MCP returns exactly what Zenvyro's AI enforces.
- **Migration:** creates the read-only role (SELECT on the tables above, INSERT on the log table) and an `mcp_requests` table (time, tool, query, hashed IP, result count).
- **Remote service:** its own docker-compose service on the same Google VM as the API, port 4100. It runs in stateless mode and returns JSON, with no long-lived streams, so it works behind the Vercel proxy. For each request it:
  1. checks the key in the URL
  2. applies the per-IP rate limit, reading the caller's IP from `x-forwarded-for`
  3. logs the request
- **Public URL:** a new rewrite in `frontend/vercel.json` sends `/mcp/:path*` to `https://api.zenvyro.site:8443` (Cloudflare, then the HTTPS proxy on the VM, see docs/deployment.md "HTTPS"), which forwards to the MCP container.
- **stdio:** runs on a developer machine and connects to the VM's Postgres on port 3333 as the read-only user.
- **Claude Code setup:** a committed `.mcp.json` at the repo root with:
  - `zenvyro`: the remote URL, including the public key
  - `zenvyro-local`: the stdio server. The database URL comes from an environment variable, so no password is committed.

## Tests

- **Unit tests** (`backend/tests/`, run with `npm test`): mocked-database tests (`mcpTools`, `mcpHttpServer`) and tests against the test database (`mcpBusinessLookup`, `mcpReadonlyRole`, `mcpStdioServer`) cover:
  - matching, the cap of 5 and the "refine" note
  - enabled-only filtering and output shape
  - the key check, the rate limit and logging
  - what the read-only role can and cannot do
- **Live tests** (`backend/tests-live/zenvyroMcp.live.test.js`, `npm run test:mcp-live`): run against the VM, through both the stdio server and the public `/mcp` URL. **Read-only:** they check the response shape against existing businesses and never write data.

## Phases

Each phase follows the usual flow: feature branch, then PR into `backend` (or `frontend`), then PR into `integration-test`.

1. Migration (read-only role and log table), query layer, both tools, stdio server and unit tests.
2. HTTP service (key, rate limit, logging), docker-compose service, Vercel rewrite, `.mcp.json` and live tests.
3. Docs: connecting from Claude Code and rotating the key.

## Known risks and deferred work

These were accepted for the testing phase and are to be revisited before wider use:

- **GDPR:** done for IPs (issue #123): the log stores a keyed hash (HMAC-SHA256 with `MCP_IP_HASH_SECRET`), never the IP. The same caller gives the same hash, so abuse can still be spotted. Keep the secret stable and private. Logs are still kept forever; a retention period can be added later.
- **Business notice:** existing businesses signed up while their rules were private. Terms and signup notices are unchanged for now.
- **Postgres exposed:** port 3333 is open to the internet. Later, restrict it in the Google Cloud firewall or use an SSH tunnel.
- **IP spoofing:** port 4100 is reachable directly, so a caller can fake `x-forwarded-for` and dodge the rate limit. The fix is HTTPS directly on the VM (Caddy or nginx) with a subdomain.
- **Claude.ai connectors and OAuth:** out of scope. Claude Code is the supported client.
