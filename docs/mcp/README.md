# Zenvyro MCP server: plan

Status: **planned, not built yet**. Agreed on 05/12/2026.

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
| Logging | Every remote request stored in the database, kept forever for now |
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

## Architecture

```
Claude Code
  |-- zenvyro-local (stdio) ---------------------------> Postgres on VM :3333
  |
  '-- zenvyro (HTTP) --> https://<vercel-domain>/mcp/<key>
                             | Vercel rewrite
                             v
                         VM 35.184.116.158:4100 (MCP container) --> Postgres on VM
```

- **Code:** new folder `backend/src/mcp/`, with one shared query layer and two entry points, stdio and HTTP. Both register the same tools. New dependency: `@modelcontextprotocol/sdk`.
- **Data:** reads `businesses` and `business_config_versions` only. Rules come from the active snapshot, so the MCP returns exactly what Zenvyro's AI enforces.
- **Migration:** creates the read-only role (SELECT on the tables above, INSERT on the log table) and an `mcp_requests` table (time, tool, query, IP, result count).
- **Remote service:** its own docker-compose service on the same Google VM as the API, port 4100. It runs in stateless mode and returns JSON, with no long-lived streams, so it works behind the Vercel proxy. For each request it:
  1. checks the key in the URL
  2. applies the per-IP rate limit, reading the caller's IP from `x-forwarded-for`
  3. logs the request
- **Public URL:** a new rewrite in `frontend/vercel.json` sends `/mcp/:path*` to `http://35.184.116.158:4100`. Vercel provides the HTTPS that Claude needs.
- **stdio:** runs on a developer machine and connects to the VM's Postgres on port 3333 as the read-only user.
- **Claude Code setup:** a committed `.mcp.json` at the repo root with:
  - `zenvyro`: the remote URL, including the public key
  - `zenvyro-local`: the stdio server. The database URL comes from an environment variable, so no password is committed.

## Tests

- **Unit tests** (`backend/tests/`, run with `npm test`): use a mocked database and cover:
  - matching, the cap of 5 and the "refine" note
  - enabled-only filtering and output shape
  - the key check, the rate limit and logging
- **Live tests** (`backend/tests-live/`, new script such as `npm run test:mcp-live`): run against the VM, through both the stdio server and the public `/mcp` URL. **Read-only:** they check the response shape against existing businesses and never write data.

## Phases

Each phase follows the usual flow: feature branch, then PR into `backend` (or `frontend`), then PR into `integration-test`.

1. Migration (read-only role and log table), query layer, both tools, stdio server and unit tests.
2. HTTP service (key, rate limit, logging), docker-compose service, Vercel rewrite, `.mcp.json` and live tests.
3. Docs: connecting from Claude Code and rotating the key.

## Known risks and deferred work

These were accepted for the testing phase and are to be revisited before wider use:

- **GDPR:** request logs store IP addresses and are kept forever. A retention period or hashed IPs is needed.
- **Business notice:** existing businesses signed up while their rules were private. Terms and signup notices are unchanged for now.
- **Postgres exposed:** port 3333 is open to the internet. Later, restrict it in the Google Cloud firewall or use an SSH tunnel.
- **IP spoofing:** port 4100 is reachable directly, so a caller can fake `x-forwarded-for` and dodge the rate limit. The fix is HTTPS directly on the VM (Caddy or nginx) with a subdomain.
- **Claude.ai connectors and OAuth:** out of scope. Claude Code is the supported client.
