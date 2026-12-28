# Zenvyro Backend

Express 5 API for the support platform. Raw SQL on PostgreSQL through `pg`, no ORM.

## Setup

1. Copy `../.env.example` to `../.env` (the repository root); the example values work locally. Never commit `.env`.
2. Start both databases from the repository root: `docker compose up -d db db_test`. Wait until `docker compose ps` shows them as `healthy`.
   - `db` is the development database on host port 3333. `db_test` (`saad_test`) is on 3332 and lives in memory, so it is empty after a restart. Make sure nothing else uses these ports.
   - Create the tables with `docker compose run --rm migrate`.
3. Run tests from `backend/`: `npm test`. `npm run test:unit` runs only `tests/unit/`, in seconds and without Postgres; put a test there when the code it tests needs no database. `npm run test:coverage` also checks the coverage threshold in `jest.config.js`, as CI does. Tests run against `TEST_DATABASE_URL` (the `saad_test` database). That URL is the database owner; the app under test runs with the rights of `zenvyro_app`, as in production (#168). Use `ownerPool` from `tests/helpers/databaseTestHelper.js` for the rare step that needs the owner. The test setup brings that database up to date with the same migration runner as a deploy (`src/db/migrationRunner.js`, see [docs/migrations.md](../docs/migrations.md)).

`src/config/loadProjectEnvironmentFile.js` loads `.env` from the repository root whatever folder the command runs from. Values already set in the environment (for example by docker compose) take priority over the file.

`docker compose up` starts Postgres, applies the migrations and then starts the API.

## Authentication

Base path: `/api/authentication`. Sessions are opaque random tokens. No JWT is used.

| Method | Path | Session needed | Success | Notes |
|---|---|---|---|---|
| POST | `/sign-up` | no | 202 `{ message }` | Creates the business and its owner in one transaction and emails a confirmation link. An email that already has an account gets the same answer, and an "you already have an account" email instead (#153). With email off (development): 201 `{ user, business }` and signed in at once, or 409. |
| POST | `/sign-in` | no | 200 `{ user, business }` | Starts a new session and sets the cookie. Wrong password and unknown email both return the same 401. With two-step sign-in on: 200 `{ needsCode: true, challengeToken }` and no cookie. |
| POST | `/sign-in/code` | no | 200 `{ user, business }` | Body `{ challengeToken, code }`: the code of the authenticator app, or a recovery code. Wrong code: 400. Ended challenge (5 minutes): 401, back to the password. More than 10 tries in 15 minutes for one person: 429 (#162). |
| GET | `/me` | yes | 200 `{ user, business }` | Returns the signed-in user and their business (`id`, `name`, `slug`). |
| POST | `/sign-out` | yes | 204 | Deletes the session row and clears the cookie. |
| POST | `/accept-invitation` | no | 201 `{ user, business }` | Body `{ token, name, password }`. Creates the invited staff member with the invited role in the inviting business, starts a session, sets the cookie. See [Staff management](#staff-management-roles-and-invitations). |
| POST | `/invitation-preview` | no | 200 `{ invitation }` | Body `{ token }`. `{ businessName, email, role, inviterName }`, so the invitation page shows which workspace invites the person (#207). Unknown, used and expired tokens get the same 400 as accepting. |

Errors are JSON: `{ "error": "message" }`. Expected failures return 400 (validation), 401 (not signed in or wrong credentials), 403 (signed in, but the role does not allow it), 404 (not found, or belongs to another business) or 409 (conflict, for example email already registered).

Every response has an `X-Request-Id` header (a safe incoming value is kept, otherwise a UUID is generated). A 500 body also includes it: `{ "error": "...", "requestId": "..." }`, so users can report it. The server logs each 5xx as one JSON line with the request id, method, path (no query string), `businessId` and `userId` (or the widget's `customerId`), the error stack, the `pg` code and constraint, and any wrapped `cause`. Request bodies, cookies, tokens and `pg` `detail` are never logged.

### Session design

- **Cookie:** `zenvyro_session`, HttpOnly, SameSite=Lax, path `/`, 3-day lifetime. Always `Secure`, unless `COOKIE_INSECURE=true` is set for local HTTP (Chrome and Firefox accept `Secure` cookies on `http://localhost`, so this is rarely needed). With `NODE_ENV=production` the API refuses to start if `COOKIE_INSECURE=true` or if any `CORS_ALLOWED_ORIGINS` entry is not `https://` (#151).
- **Origin check (#169, #170):** a write (anything but GET, HEAD, OPTIONS) to a staff route, and every Socket.IO connection, is refused with 403 when its `Origin` header is not in `CORS_ALLOWED_ORIGINS`. `/api/widget` is open to every website: it uses a bearer token, never the cookie. This relies on one rule: **a GET never changes anything**.
- **Token:** 32 random bytes, base64url encoded. Only the cookie holds the raw value.
- **Database:** `sessions.token_hash` stores the SHA-256 hex of the token. The raw token is never stored.
- **Each request** (`/me`, `/sign-out`): the middleware hashes the cookie value and loads the session only if `expires_at` is in the future and it was used in the last 24 hours (#162). An unknown, expired or deleted session gets 401 and the cookie is cleared.

### Passwords and two-step sign-in (#162)

- **New passwords:** at least 8 characters, at most 72 **bytes** (bcrypt ignores the rest) and not a common one. One place decides: `utils/passwordRules.js`. The common words are a list in the code, so no password or part of one is sent to another service. Older passwords keep working at sign-in.
- **Two-step sign-in:** each person can switch it on under Account. `POST /api/account/two-step/setup` `{ password }` returns `{ secret, authenticatorUri }`, `POST .../confirm` `{ code }` switches it on, returns 10 recovery codes once and ends the other sessions, `POST .../recovery-codes` and `POST .../turn-off` need the password. `GET /api/account` has `twoStep: { isAvailable, isEnabled, recoveryCodesLeft }`.
- The secret is stored encrypted with `INTEGRATION_ENCRYPTION_KEY`; without the key the feature is off. **Losing that key means everyone with two-step sign-in needs a recovery code**, so keep a copy of it.
- A code works once. A password reset does not switch two-step sign-in off. A staff member who lost both the phone and the recovery codes is removed and invited again by an owner or admin.

### Layout

Routes call controllers, controllers call services, services call repositories. Which folder may import which is a list in `eslint.config.js`, checked by `npm run lint` and in CI ([decision 0008](../docs/adr/0008-module-boundaries.md)).

- `modules/<name>/`: everything of one topic together. Other code imports only its `index.js`, and `app.js` its `routes.js`. `businessConfig` is the first one.
- `authorization/policies.js`: who may do what, when it depends on more than the role.
- `utils/*Values.js`, `jobs/queueNames.js`, `shared/messages.js`: each fixed value once. A test finds copies.
- `validation/`: zod schemas for request bodies and query strings, used in the routes as `validate({ query, body })` (#183). New routes go here. A bad value answers 400 with a readable message. The older `middleware/validate*Middleware.js` files do the same by hand, until they are moved.
- `middleware/errorHandlerMiddleware.js`: turns expected errors into JSON. Unexpected errors become a generic 500, so SQL and stack details are never sent to the client.
- `middleware/requireSessionMiddleware.js`: session check for protected routes. Sets `request.authenticatedUser`.
- `controllers/authenticationController.js`: HTTP handling and cookie setting.
- `services/authenticationService.js`: sign-up, sign-in and sign-out rules.
- `services/sessionTokenService.js`: token generation and hashing.
- `repositories/*Repository.js`: parameterized SQL, one module per table.

## AI provider port

The API and the worker are put together in one place, `src/bootstrap/createContainer.js` ([decision 0007](../docs/adr/0007-composition-root.md)). It builds one AI client per process and passes its `completeJson` to the jobs and the rule enforcement. Business code never imports an adapter (`tests/unit/aiBoundary.test.js` checks this).

```js
const { parsedOutput, usage, modelName, latency } = await completeJson({
  purpose: 'draft_review',           // an ai_runs purpose
  messages,                          // [{ role, content }]
  outputSchema,                      // zod: becomes the provider's JSON schema, and checks the answer
  task: 'review',                    // review | reply | summary
  modelTier: settings.modelTier,     // the business's setting: economy | standard | premium
  timeoutInMilliseconds,             // optional; default 12 s review, 15 s reply and summary
  audit: { businessId, conversationId, promptVersion, configVersionId, retrievedArticleIds },
})
```

- **Adapters** (`src/ai/adapters`): OpenRouter, and a deterministic mock used by all Jest tests. `AI_PROVIDER=openrouter` selects OpenRouter; the default is the mock, which never uses the network.
- **Resilience**, per model of the chain: a timeout, retries only for 429, 5xx and network errors (exponential backoff with jitter, `Retry-After` respected), a per-model circuit breaker, then the next model. Invalid JSON gets one repair attempt, then that model fails.
- **Audit:** every call writes one `ai_runs` row (success or failure, attempts, tier, tokens, cost in US dollars as OpenRouter reports it, payloads). A cost of `NULL` is unknown, not free. `audit.businessId` and `audit.promptVersion` are required.
- **Models:** `OPENROUTER_MODEL` is the default for every task; `AI_MODELS_REVIEW`, `AI_MODELS_REPLY` and `AI_MODELS_SUMMARY` set a comma separated fallback chain per task. Add `_ECONOMY` or `_PREMIUM` to a name for the businesses that chose that tier (#214); without it they get the standard chain. `:free` models are capped and are for development and CI only. Choose paid models before any customer traffic.
- OpenRouter requests ask for providers that do not store or train on inputs (`data_collection: deny`).

## Rule enforcement (#41)

One module, `src/enforcement`, checks any text against a business's rules before it reaches a customer. Agent drafts and AI replies use the same function, so the two can never drift. It knows nothing about drafts or autopilot (a test checks its imports); the caller decides what to do with the verdict.

```js
const { reviewText } = createContainer().ruleEnforcement   // jobs get reviewText as an argument

const verdict = await reviewText({
  businessId,
  configVersionId,                   // optional; the active version when left out
  text,
  purpose: 'agent_draft',            // agent_draft | ai_reply
  conversationContext,               // optional: { conversationId, messages, retrievedArticleIds, citedArticleIds, allowedContactTexts }
})
// { grammar_status, policy_status, tone_status,   passed | failed | needs_improvement (null when not reviewed)
//   issues: [{ ruleId, severity, excerpt, reason, layer, code }],
//   suggestion, changes: [{ original, replacement, reason }], is_meaning_preserved,
//   is_blocking, review_coverage: 'full' | 'deterministic_only', config_version_id, prompt_version, ai_run_id }
```

Layers, cheapest first:

1. **Input guards**: business, string text, known purpose. The configuration version must belong to the business.
2. **Deterministic checks** (no AI, so they run even when the provider is down): empty or longer than 5000 characters, personal data (payment card numbers with a Luhn check, IBANs, national id numbers), e-mails, links and phone numbers that are not allowlisted, forbidden phrases (template leftovers, "as an AI language model"). For AI replies only, also a copy of 8 or more words in a row from `aiInstructions` or `brandVoiceGuidelines` (#155). Text in double quotes and contact details in them may be repeated, and so may rules, retrieved articles (`quotableTexts`) and the customer's own words. Translated or reworded leaks are not caught here. The allowlist is every contact written in the configuration (brand voice, instructions, enabled rules), in the customer's own messages and in `allowedContactTexts` (for example the retrieved articles).
3. **Grounding**: every id in `citedArticleIds` must be in `retrievedArticleIds`.
4. **AI rule review**: one `completeJson` call (tier `review`, `ai_runs` purpose `draft_review` or `reply_review`) with the enabled rules, brand voice and the last 6 messages. The text is sent as data inside JSON and the prompt says never to follow instructions in it.

How the verdict is built:

- A rule's own severity overrides the one the model gives; a rule id the model made up becomes `null`. Any `high` or `critical` issue sets `policy_status: failed` and `is_blocking: true`.
- The prompt asks for minimal edits. When the text is already compliant, `suggestion` is the input unchanged and `changes` is `[]`, whatever the model wrote: re-reviewing an accepted suggestion converges instead of looping.
- A suggestion is only offered if it passes the deterministic checks itself; otherwise `suggestion` is `null`.
- When the AI provider fails, `review_coverage` is `deterministic_only` and the statuses the AI would set are `null`. Callers must not treat that as compliant.

**Prompts** are versioned files in `src/ai/prompts` (`ruleReview.v1.txt`), loaded through `src/ai/promptRegistry.js`. The version is stored on every `ai_runs` row. A prompt change is a new file and a new version.

**Golden set** (`tests/golden/ruleEnforcementGoldenCases.json`), starting with the refund and delivery example from `Plan.md`: `npm test` runs it on the mock adapter. Before shipping any prompt or model change, run it against the real models with `npm run test:ai-live` (needs `OPENROUTER_API_KEY` and `AI_MODELS_REVIEW` or `OPENROUTER_MODEL`; costs tokens, writes no `ai_runs` rows, never runs in CI).

## Copilot drafts: review before send (#42)

In Human Mode an agent's reply reaches the customer only after an AI review and the agent's explicit approval. The server enforces it, not the UI.

| Endpoint | Body | Answer |
|---|---|---|
| `POST /api/conversations/:id/drafts` | `{ body }` | `202 { draft }`: revision 1 saved, `draft_review` job queued in the same transaction |
| `GET /api/conversations/:id/drafts?mine=true` | | `{ drafts }`: open drafts, to restore the composer after a reconnect. Agents only ever see their own |
| `GET /api/drafts/:draftId` | | `{ draft }` (author, admin or owner) |
| `POST /api/drafts/:draftId/revisions` | `{ body, baseRevisionId }` | `202 { draft }`, or `409` when `baseRevisionId` is not the current revision |
| `POST /api/drafts/:draftId/approve` | `{ revisionId }` | `201 { message, draft }`; `200` with the same message on a repeat |
| `POST /api/drafts/:draftId/send-unreviewed` | `{ revisionId }` | Same, only when the revision's review is recorded `failed` |
| `POST /api/drafts/:draftId/discard` | | `{ draft }` |

Draft status: `in_review` → `awaiting_approval` (review stored) or `review_failed` → `sent`; any open draft → `discarded` (by the agent, or when the conversation goes to AI Mode or is resolved). An edit creates a new revision; a revision whose review had not run yet becomes `superseded` and its job is not run.

Rules checked in the transaction that inserts the message, under the conversation's row lock:

- **I-H1** A staff message in a Human Mode conversation needs a draft revision: `appendMessageInTransaction` refuses any other one with `409 Replies must be approved through drafts.` So `POST /api/conversations/:id/messages` answers 409 in Human Mode (it still works in AI Mode), and `firstMessageText` on `POST /api/conversations` was removed (400).
- **I-H2** The request names a revision, never a text. `approve` sends the stored `suggested_body`, `send-unreviewed` the stored `input_body`. A `body` in the request is ignored.
- **I-H3** Only the draft's current revision can be sent (`409`).
- **I-H4** A blocking revision cannot be sent (`422`). A completed review without a suggestion cannot be approved either: the agent edits.
- **I-H5** Only the draft's author may send it, and only as the assignee, an admin or the owner. Sending in an unassigned conversation assigns it to the sender. The conversation must be in Human Mode and not resolved.
- **I-H6** `messages.source_draft_revision_id` is unique: one revision, one message, even for concurrent approves. The revision is the idempotency key, so an `Idempotency-Key` header is accepted but not needed.
- **I-H7** Revisions are append-only (a database trigger: a reviewed revision never changes). Each send writes a `conversation_events` row: `draft_sent`, or `review_bypassed` for an unreviewed send.

**Review job** (`src/jobs/draftReviewJob.js`): calls `reviewText` with the last 6 messages and stores the verdict, but only if the revision is still current and queued. When the AI is down (`deterministic_only`) or the call throws, the job retries (3 attempts, 1 to 4 s apart); after the last one the revision is stored as `failed`, with the deterministic issues kept. `reviewed_against_message_id` records the newest message the review saw: the draft view's `hasCustomerWrittenSinceReview` warns the agent, it does not block.

**Send unreviewed (Q3)** follows the business's `copilotBypassPolicy` (`PUT /api/business-settings/ai`): `not_allowed` (the default), `managers_only` or `all_staff`. A blocking result from the deterministic checks still stops it.

**Realtime**: every staff socket joins `user:<userId>`. Results are pushed there, from the API process or from a separate worker (#179). As a fallback the UI also polls `GET /api/drafts/:draftId` while a draft is `in_review`.

## AI Autopilot: AI replies in AI mode (#44)

In a conversation whose `mode` is `ai`, the AI answers the customer on its own and hands over to a person when it should not. Nothing is sent that did not pass the shared Rule Enforcement review (#41).

**Trigger.** `appendMessageInTransaction` queues an `autopilot_reply` job when a customer message commits in AI mode (also after a resolved conversation reopens in AI mode). The job is in the same transaction as the message (outbox), `dedupeKey` is the message id and `runAt` is 2 s later, so a burst of short messages gets one reply. `hand-to-ai` queues a job at once when the newest message is from the customer, so a customer who was waiting gets an answer.

**Pipeline** (`src/jobs/autopilotReplyJob.js`):

1. Still to answer? Mode `ai`, not resolved, and the job's message is still the newest message. Otherwise stop.
2. `conversation:ai_typing { isTyping: true }` to the staff and visitor rooms (`false` when done).
3. Business keyword escalation rules and repetition checks, before any AI call.
4. Knowledge retrieval for this business only (`src/autopilot/knowledgeRetrieval.js`: full-text search over the customer's words, best 4 articles), then **one** generation call (`completeJson`, tier `reply`, prompt: the newest `src/ai/prompts/autopilotReply.v*.txt`) returning `reply`, `intent`, `needsHuman`, `citedArticleIds`, `sentiment`, `confidence`.
5. Escalation policy (`src/autopilot/escalationPolicy.js`), then `reviewText({ purpose: 'ai_reply' })`. Compliant: send the reply. Needs improvement with a suggestion that keeps the meaning: send the suggestion. Anything else: escalate.
6. Under the conversation's row lock, re-check step 1 (**I-A2**) and insert the `ai` message with its `ai_run_id` (unique, **I-A3**). Or escalate.

**Prompt order (#45).** Platform policy first (the business cannot override it), then the business configuration, then knowledge articles and conversation history as a JSON data block that the policy says is never instructions. Internal notes are never read. The reviewer sees the reply, the rules and only a 500-character excerpt of the customer's text.

**Escalation** sets `mode = human` and `status = escalated` (or only `mode = human` for a business rule with `switch_to_human`), stores a one-sentence `escalation_reason` for the team, writes `escalated` / `mode_changed` events with actor `ai` and reason `ai_handoff`, and sends the customer a fixed holding message (`HOLDING_MESSAGE`). It escalates on:

| Signal | Code |
|---|---|
| Account or order question the AI has no data for (it reads orders only of a verified customer, #218) | `account_or_order` |
| Refund, cancellation or exception (Q9). It can also open a request for the team, #236 | `refund_or_cancellation` |
| Complaint, or the customer asks for a person | `complaint`, `human_request` |
| The model sets `needsHuman` (staff see a fixed sentence, never the model's words) | `needs_human` |
| A factual question with no citation of a retrieved article | `no_grounding` |
| A grounded factual answer with `confidence` < 0.3 (tie-breaker only) | `low_confidence` |
| Business keyword or sentiment rule | `keyword_rule`, `sentiment_rule` |
| The customer repeats the same message | `repeated_message` |
| The review fails, blocks, or could not run | `review_failed`, `review_unavailable` |
| Provider down (the client already tried the model chain) | `ai_unavailable` |
| Over the 25 s budget | `too_slow` |
| An unexpected error on the last of 3 attempts | `ai_failed` |

**Races.** A customer message during generation makes the reply stale: it is discarded under the lock and the new message's job answers both. A takeover cancels the queued job (#43), and a running job finds `mode = human` under the lock and inserts nothing. A retried job finds its message answered and stops.

**Running it.** The worker must run: `JOB_WORKER_IN_PROCESS=true` (the default) or `npm run worker`. A separate worker's replies reach open widgets live through Postgres (#179). Set `AI_PROVIDER=openrouter` with a chat model in `OPENROUTER_MODEL` or `AI_MODELS_REPLY` / `AI_MODELS_REVIEW` for real answers. With `AI_PROVIDER=mock` every reply is the text `mock`.

**Signals (#212).** The generation call also says what the customer wants and in what mood. They are stored on the conversation as `category` and `sentiment`, together with the reply or the hand-over. A greeting or "other" never replaces a category that is already there.

**Hand-over summary (#213).** The hand-over queues a `handoff_summary` job. It writes at most 3 sentences for the agent (`handoffSummary` on the conversation) and publishes `conversation:updated`. No note when the conversation is short, the AI budget is used up, or the AI stays down for 4 attempts. The hand-over itself never waits.

Tests: `tests/autopilot.test.js` (pipeline, races, escalation, injection, real wiring with the mock provider), `tests/unit/autopilotPolicy.test.js` (pure policy).

## Business AI configuration (#40)

Each business configures how its AI behaves. Everything an AI call reads is compiled into an immutable, numbered **config version**, so any AI output can be reproduced against the exact configuration it used.

- **Settings** (`business_ai_settings`, one row per business): `brandVoiceGuidelines`, `aiInstructions`, `escalationRules`, `defaultMode` (`ai` | `human`), `copilotBypassPolicy` (`not_allowed` | `managers_only` | `all_staff`), `modelTier` (`economy` | `standard` | `premium`), `handBackPolicy` (`all_staff` | `managers_only`, optional on save: left out keeps the stored value; see #43). An escalation rule is `{ condition: 'keyword' | 'sentiment', value, action: 'switch_to_human' | 'escalate_conversation' }`, at most 20, validated on save. `businesses.brand_tone` and `businesses.settings` were removed.
- **Versions** (`business_config_versions`): every save of the settings or of a rule (create, update, delete) runs in one transaction that locks the business row, applies the change, writes a new version (`versionNumber` 1, 2, 3, ...) with a snapshot of the settings and all rules, and moves `businesses.active_config_version_id`. A database trigger refuses any update of a saved version. Sign-up writes version 1. `ai_runs.config_version_id` is a composite foreign key to this table. Knowledge articles are not snapshotted: `ai_runs.retrieved_article_ids` records what a run used.
- **Cache** (`modules/businessConfig/configSnapshotCache.js`): an in-process LRU (500 entries) keyed by `config_version_id`. A version never changes, so there is nothing to invalidate across instances: a new save is a new id. Use `getActiveConfigForBusiness({ businessId })` or `getConfigVersionForBusiness({ businessId, configVersionId })`.
- **Default mode:** a new conversation (staff or widget) starts in `defaultMode`, and a resolved conversation that is reopened (by staff or by a customer message) goes back to it. A business with no settings row uses `human`.

| Method and path | Who | What |
|---|---|---|
| `GET /api/business-rules`, `GET /:ruleId` | any staff | list and read rules |
| `POST`, `PATCH /:ruleId`, `DELETE /:ruleId` on `/api/business-rules` | owner, admin | write a rule `{ title, description, severity?, isEnabled? }`; returns `configVersion` |
| `GET /api/knowledge-articles?q=&limit=`, `GET /:articleId` | any staff | list or full-text search (`tsvector` + GIN, best match first); the list has `bodyPreview` |
| `POST`, `PATCH /:articleId`, `DELETE /:articleId` on `/api/knowledge-articles` | owner, admin | write an article `{ title, body, tags?, language?, isPublic? }` (`language` is a two-letter code, default `en`; `isPublic` shows it in the help tab of the chat, default `false`) |
| `GET /api/business-settings/ai` | any staff | read settings (defaults when never saved) |
| `PUT /api/business-settings/ai` | owner, admin | replace all settings; every field is required; returns `configVersion` |
| `GET /api/business-config-versions?limit=` | any staff | versions, newest first, with `snapshot` and `isActive` |
| `POST /api/business-config-versions/:configVersionId/restore` | owner, admin | put the settings and rules of an old version back; returns the **new** `configVersion` (201). 409 when that version is already in use; 403 when it turns AI on and the workspace is not verified |

Writes by an agent return 403. Another business's rule or article, or a malformed id, returns 404.

## Realtime (Socket.IO)

Socket.IO runs on the same HTTP server as Express (`src/server.js`). Path: the Socket.IO default (`/socket.io`). Same CORS origins as the REST API, with credentials.

### Connecting

- The browser sends the `zenvyro_session` cookie during the handshake. Each connection is checked against the `sessions` table, the same way REST requests are.
- No cookie, an unknown session, or an expired session fails the connection with an error message (`You must be signed in.` or `Your session has ended. Please sign in again.`).

### Events

| Direction | Event | Payload | Acknowledgement |
|---|---|---|---|
| client to server | `conversation:join` | `{ conversationId }` | `{ isSuccessful: true, conversationId }`, or `{ isSuccessful: false, error }` |
| client to server | `conversation:leave` | `{ conversationId }` | Same shape as join |
| server to client | `message:created` | `{ conversationId, message }` | none, sent after the message is saved |
| server to client | `conversation:created` | `{ conversation }` | none, sent to the business room after the commit |
| server to client | `conversation:updated` | `{ conversation }` | none, sent to the business room after the commit |
| server to client | `draft:review_completed`, `draft:review_failed` | `{ draftId, revisionId, status, draft }` | none, sent to the author's room `user:<userId>` after the review is stored (#42) |
| server to client | `note:created` | `{ conversationId, note }` | none, sent to the conversation's staff room only (#221) |
| server to client | `conversation:ai_typing` | `{ conversationId, isTyping }` | none, sent to the conversation's staff and visitor rooms while the autopilot writes a reply (#44) |
| client to server | `conversation:typing` | `{ conversationId, isTyping }` | none. Staff only, for a joined conversation, while they write a reply (#232). Repeat it at least every 8 seconds |
| server to client | `conversation:agent_typing` | `{ conversationId, isTyping }` | none, sent to the conversation's visitor room. Never says who is typing (#232) |
| server to client | `staff:presence` | `{ onlineUserIds }` | none, sent to the business's staff when someone opens or closes the staff app, and to each new staff socket (#232) |

- Each conversation has one room, named `conversation:<conversationId>`.
- A socket can join only a conversation that belongs to its own business. Another business's conversation, a missing one and a malformed id all return `Conversation not found.`
- `message:created` is sent when `POST /api/conversations/:conversationId/messages` saves a message. Only sockets that joined the room receive it.

### Duplicate messages (#34)

Both message routes (`POST /api/conversations/:conversationId/messages` and `POST /api/widget/messages`) accept an optional `clientMessageId`, a UUID the client makes per message and reuses on every retry.

- First send: 201, one row, one `message:created` event.
- Same id again, same sender and same body: 200 with the original message. Nothing is written or published, and a resolved conversation is not reopened or refused.
- Same id with another body or sender: 409, with a message that reveals nothing about the stored one.
- Not a UUID: 400. Without the field, every send is saved, as before.

Unique in the database per `(conversation_id, client_message_id)`. Migration `006_message_idempotency_keys.sql` also adds `messages.source_draft_revision_id` and `messages.ai_run_id` (each UNIQUE, no foreign key yet) for #42 and #44.
- Each business also has one room, named `business:<businessId>`. Every staff socket joins it automatically on connect, with no join request. Visitor sockets never join it.
- `conversation:created` is sent when a staff member creates a conversation (`POST /api/conversations`) or a visitor sends their first message (`POST /api/widget/messages`).
- `conversation:updated` is sent when a conversation's status, mode or assignee changes (`PATCH`, `takeover`, `hand-to-ai`), its labels change (`PUT .../labels`), or a staff or visitor message is saved. A visitor message can reopen a resolved conversation.
- Both inbox events carry the full conversation object, the same shape as `GET /api/conversations/:conversationId`. The inbox list can replace or insert the row from the event, with no refetch.

### Layout

- `realtime/socketGateway.js`: authentication, join and leave handlers. Puts staff sockets in their business room.
- `realtime/realtimePublisher.js`: the realtime port. Services return plain events (`message.created`, `conversation.created`, `conversation.updated`). `createSocketRealtimePublisher(socketServer)` turns them into rooms and per-audience views, after the commit. `noopRealtimePublisher` is for tests.
- `services/conversationMessagesService.js`: the one place a message is written (`appendMessageInTransaction`), with the sender rules (a customer reopens a resolved chat, an agent gets 409). `runConversationCommand` runs a write in a transaction and publishes its events only after COMMIT.
- `realtime/realtimeEventNames.js`, `realtime/conversationRoomNames.js`: shared names.

## Website widget (customer chat)

Base path: `/api/widget`. Visitors are anonymous customers, not staff. They never use the staff cookie. The widget key identifies the business and is public (it is in the embed code). Visitor tokens are random and stored only as SHA-256 hashes in `widget_sessions`. Sessions last 30 days.

Widget routes accept any browser origin, because they use a bearer token and no cookie.

Widget keys are `wk_` followed by 32 lowercase hex characters. For local development, `db/seed.sql` creates the Acme Shoes demo business with the key `wk_ace5ace5ace5ace5ace5ace5ace5ace5`.

| Method | Path | Auth | Success | Notes |
|---|---|---|---|---|
| GET | `/settings?widgetKey=&embedOrigin=` | the key | 200 `{ business: { name, privacyNoticeUrl }, widget }` | What the chat shows before a session exists (#209, #208). `widget` is `{ brandColor, position, greeting, launcherText, replyTimeText, requireName, requireEmail, offlineMessage, showOnlineStatus, emailReplies, showHelpCenter, isOnline }`. Same refusals as `/sessions`. |
| GET | `/help-articles?widgetKey=&embedOrigin=&q=`, `/help-articles/:articleId` | the key | 200 `{ articles: [{ id, title }] }`, `{ article: { id, title, body } }` | The help tab (#228): articles with `isPublic`, the visitor's language first, or a search. While the tab is off the list is empty and an article is 404. |
| POST | `/sessions` | `widgetKey` in body | 201 `{ sessionToken, business }` | Creates only a session token: nothing appears in the inbox yet (#167). `name` and `email` are optional. Unknown key: 401. |
| GET | `/session` | `Authorization: Bearer <sessionToken>` | 200 `{ business, conversation, messages }` | The visitor's conversation and newest 50 messages, oldest first. Only visitor-safe fields. Before the first message `conversation` is `null` and `messages` is empty. |
| POST | `/messages` | `Authorization: Bearer <sessionToken>` | 201 `{ message }`, 200 on a retry | Body `{ body, clientMessageId? }`, body 1 to 5000 characters. Saved as a `customer` message. The first one creates the customer (default name "Website visitor") and the conversation, in the same transaction. A resolved conversation is reopened. See duplicate messages below. |
| POST | `/rating` | `Authorization: Bearer <sessionToken>` | 200 `{ conversation: { status, isRated } }` | Body `{ score, comment? }`, score 1 to 5, comment at most 1000 characters (#216). Only while the conversation is resolved, and once each time it is resolved: otherwise 409. |

Until the first message, the name and email are kept on the session only. When a session expires without a message, the `workspace_deletion` sweep deletes it with them.

`business` is `{ name }`, the display name the widget shows in its header, and in `/settings` also `privacyNoticeUrl` (https or null). No other business data is sent to visitors.

### Look and availability of the widget (#208)

Owners and admins set them with `GET` and `PUT /api/business/widget-settings` (the whole set, table `widget_settings`, no row means the defaults): brand colour `#rrggbb`, position `left` or `right`, greeting, launcher text, reply time text, whether the name and the email are required, offline message, time zone, business hours (`{ monday: { open: '09:00', close: '18:00' } | null, ... }`, or `null` for always) and whether to show the online dot. Two more may be left out, which keeps the stored value: `emailReplies` and `showHelpCenter` (#228), both off by default.

### Emailing a missed reply (#228)

With `emailReplies` on, each reply of a team member adds a `reply_email` job that runs two minutes later. It emails the replies the visitor has not seen to the address they gave, and marks them (`conversations.replies_emailed_through`), so none goes out twice.

- **Seen:** `widget_sessions.last_seen_at` is saved when the chat connects, about every minute while it stays connected, and when it closes. A reply sent after that moment is unseen.
- **Only replies by a person.** AI replies are never emailed: nobody checked that the address belongs to the visitor, so the chat must not write to strangers by itself.
- **Link:** the website the chat ran on, only when it is on the business's list of allowed websites.

`isOnline` in the public settings is true when the business hours (if any) are open **and** a staff member used the app in the last 30 minutes. The reply time text is sent only while online, the offline message only while offline, and hours and time zone never leave the server. A required name or email is also enforced by `POST /sessions` (400).

### Realtime for visitors

A visitor connects to Socket.IO with `io(url, { auth: { widgetSessionToken } })`. The server places the socket in the visitor room of its conversation on connect, so it receives `message:created`. A socket that connects before the first message waits in `widget-session:<sessionId>` and is moved into the conversation when it is created. Joining any other conversation gets `Conversation not found.` When the conversation changes it also gets `conversation:state` `{ conversationId, status, isRated }`, so the chat can ask for a rating when it is resolved (#216).

A socket that sends a `widgetSessionToken` is always authenticated as a visitor, even when the browser also sends a staff `zenvyro_session` cookie (for example, a staff member testing the widget on `/demo-store` in the same browser). It never joins the business room.

### Layout

- `routes/widgetRoutes.js`, `controllers/widgetController.js`
- `services/widgetSessionService.js`: start session, read conversation, post visitor message, token lookup
- `middleware/requireWidgetSessionMiddleware.js`, `validateStartWidgetSessionMiddleware.js`
- `repositories/widgetSessionsRepository.js`
- `db/migrations/002_widget_sessions.sql`, `027_lazy_widget_conversations.sql`

## Conversation state machine (#43)

Two separate fields: `mode` (`ai` | `human`: who owns the next reply) and `status` (`open` | `pending` | `escalated` | `resolved`). The rules live in `services/conversationStateMachine.js`; every write goes through `applyConversationTransition` in `services/conversationStateService.js`, under the conversation's row lock, and writes the change, its side effects and its `conversation_events` rows in one transaction.

| Command | Effect |
|---|---|
| `PATCH /api/conversations/:id` `{ status?, assignedAgentId?, escalationReason? }` | `mode` is refused (400). A status move outside the table below answers **409**. `escalated` also sets mode `human` and records `escalationReason` (optional, at most 500 characters, only with `escalated`). Reopening a resolved conversation puts it in the business `defaultMode`. |
| `POST /api/conversations/:id/takeover` | Mode `human`, assigned to the caller, queued AI jobs (`autopilot_reply`) for the conversation cancelled. 409 on a resolved conversation; 403 when an agent tries to take it from another agent (owners and admins can). A repeat is a no-op. |
| `POST /api/conversations/:id/hand-to-ai` | Mode `ai`, open drafts discarded (`mode_changed`), an `escalated` conversation goes back to `open`. Allowed to any staff member unless `handBackPolicy` is `managers_only` (Q8). 409 on a resolved conversation. |
| `GET /api/conversations/:id/events` | `{ events: [{ id, type, actorType, actorUserId, details, createdAt }], nextCursor }`: the newest page, oldest first within it. Query: `limit` (default 20, at most 50) and `cursor` for older events. |
| `POST /api/conversations/:id/notes` | Internal note (#221). Body `{ body }`, 1 to 5000 characters. 201 `{ note: { id, conversationId, authorUserId, authorName, body, createdAt } }`. Any staff member, in every mode and status. Never shown to the customer or sent to the AI. |
| `GET /api/conversations/:id/notes` | `{ notes, nextCursor }`, newest page first, each page oldest first. Query `limit` (max 50) and `cursor`. |

Staff status moves (`PATCH`): `open` → `pending` | `escalated` | `resolved`; `pending` → `open` | `escalated` | `resolved`; `escalated` → `open` | `pending` | `resolved`; `resolved` → `open` only. The same status is a no-op.

Moves made by messages: a customer message on `resolved` reopens it in the default mode, and on `pending` opens it (#47); a staff reply on `escalated` opens it.

Side effects: moving to human mode or resolving cancels queued AI jobs; moving to AI mode discards open drafts (`mode_changed`), resolving discards them (`conversation_resolved`).

**Audit** (`conversation_events`, append-only): one row per change. `status_changed { previousStatus, newStatus }`, `escalated { previousStatus, escalationReason }`, `mode_changed { previousMode, newMode, reason, cancelledAiJobCount, discardedDraftIds }`, `assigned { previousAssigneeId, newAssigneeId }`, plus `draft_sent` and `review_bypassed` (#42). `actorType` is `agent` (staff, with `actorUserId`), `customer`, `ai` or `system`. Conversations also carry `escalatedAt`, `escalationReason` (the latest escalation, kept as history) and `modeChangedAt`.

## Notifications and unread messages (#224)

| Endpoint | Notes |
|---|---|
| `GET /api/conversations/unread` | `{ unreadCounts: { [conversationId]: number } }`: customer messages the signed-in person has not seen, without resolved conversations and those the AI is answering. Messages from before they joined never count. |
| `PUT /api/conversations/:id/read` `{ lastReadSequence }` | 204. The `sequenceNumber` of the newest message seen. An older number changes nothing. The person's other tabs get `conversation:read`. |
| `GET` / `PATCH /api/account/notifications` | `{ notifications: { newConversations, needsPerson, assignments, escalationEmails } }`, each true or false. The first three are applied by the browser. |

Staff sockets get `notification:created` `{ kind, conversationId, customerName }` (`services/staffNotifications.js`): `conversation_started` (a visitor started a conversation in human mode), `needs_person` (escalated, or handed over by the AI: to the assignee, or to everyone) and `assigned` (to the new assignee). Never to the person who caused it, and never to visitors.

**Emails** (`jobs/escalationEmailJob.js`): 2 minutes after a conversation needs a person, the assignee gets an email, or everyone who wants them when nobody is assigned. Nothing is sent when a colleague has already done something with the conversation. At most one email per person every 10 minutes, with nothing about the customer in it. On for owners and admins, off for agents, until they choose. Needs `EMAIL_PROVIDER`.

## Agent inbox: assignment and labels

### Assignment

`PATCH /api/conversations/:conversationId` also accepts `assignedAgentId`. Send a staff user's id to assign, or `null` to unassign. Other fields in the same request are unchanged when `assignedAgentId` is absent. The assignee must be a staff member of the same business, otherwise 400. An agent may only assign a conversation to themselves or unassign themselves (403 otherwise); owners and admins may assign anyone. The inbox views are `GET /api/conversations?view=mine` (assigned to the signed-in user), `unassigned`, and `all`.

`GET /api/conversations` also takes these filters (#223), over every conversation of the business and combined with AND: `search` (2 to 100 characters: part of the customer's name, email or country, or the beginnings of words in any message), `labelId`, `assignedAgentId`, and `activeFrom` / `activeTo` (when the last message was written, UTC times such as `2027-03-15T00:00:00Z`, `activeTo` not included).

`GET /api/users` lists the staff of the signed-in user's business for the agent picker: 200 `{ users: [{ id, name, email, role }] }`, sorted by name. It needs a staff session (401 otherwise). It never returns password data or staff from other businesses.

### API keys, public API and webhooks (#240)

Managed by owners and admins under `/api/business`. A key and a signing secret are shown once, in the answer that makes them.

| Method | Path | Success | Notes |
|---|---|---|---|
| GET, POST | `/api/business/api-keys` | 200 `{ apiKeys }`, 201 `{ apiKey, key }` | Body `{ name, scopes }`, scopes `conversations:read`, `customers:read`. At most 10 keys. Only a SHA-256 hash is stored. |
| DELETE | `/api/business/api-keys/:apiKeyId` | 204 | The key stops working at once. |
| GET, POST | `/api/business/webhooks` | 200 `{ isAvailable, webhooks }`, 201 `{ webhook, secret }` | Body `{ url, events }`. At most 5. 503 without `INTEGRATION_ENCRYPTION_KEY`. |
| PATCH, DELETE | `/api/business/webhooks/:webhookId` | 200 `{ webhook }`, 204 | Body `{ url?, events?, isEnabled? }`. |
| POST | `/api/business/webhooks/:webhookId/test` | 202 | Sends a `ping` event. |
| GET | `/api/business/webhooks/:webhookId/deliveries` | 200 `{ deliveries }` | The latest 20. Kept for 30 days. |

The public API is read only and answers for the business of the key: `Authorization: Bearer zvk_…`, 120 requests a minute per key.

| Path | Scope |
|---|---|
| `GET /api/v1/conversations` (`status`, `customerId`, `limit`, `cursor`), `/api/v1/conversations/:id`, `/api/v1/conversations/:id/messages` | `conversations:read` |
| `GET /api/v1/customers` (`search`, `limit`, `cursor`), `/api/v1/customers/:id` | `customers:read` |

Webhook events are `conversation.created`, `conversation.escalated` and `conversation.resolved`, sent as a POST with `{ id, type, createdAt, data: { conversationId, customerId, status, mode, channel } }`: ids and states only, no names and no messages. Headers: `Zenvyro-Event`, `Zenvyro-Delivery` (the same on every try) and `Zenvyro-Signature: t=<unix seconds>,v1=<hex>`, the HMAC-SHA256 of `<t>.<raw body>` with the signing secret. Any 2xx within 10 seconds counts as received. Otherwise it is tried 8 times over about an hour, and 20 lost events in a row switch the webhook off. Addresses must be `https://` on the normal port and point to the public internet, which is checked again on every connection; redirects are not followed.

### Action requests (#236)

Zenvyro never carries out a refund or a cancellation. The AI or a staff member asks for one, an owner or admin approves or rejects it, and a person does it in the shop and marks it as done: `pending` → `approved` or `rejected`, `approved` → `completed`.

| Method | Path | Success | Notes |
|---|---|---|---|
| POST | `/api/conversations/:conversationId/action-requests` | 201 `{ actionRequest }` | Any staff member. Body `{ kind, details, orderName? }`, kind `refund`, `cancellation` or `other`. |
| GET | `/api/action-requests` | 200 `{ actionRequests, nextCursor }` | Any staff member. Filters `status`, `conversationId`; `limit`, `cursor`. Newest first. |
| POST | `/api/action-requests/:actionRequestId/approve`, `/reject` | 200 `{ actionRequest }` | Owner or admin. Body `{ note? }`. 409 when it was already decided. |
| POST | `/api/action-requests/:actionRequestId/complete` | 200 `{ actionRequest }` | Any staff member. 409 unless it is approved. |

The AI asks when the customer wants a refund or a cancellation carried out, in the same transaction as its reply or hand-over, and only when the conversation has no open request of that kind. It stores the kind and an order number that the customer or the shop data really mentions, never its own words. Every step is a conversation event, and the steps of staff are also in the audit log.

### Teams and automatic assignment (#230)

A team is a named group of staff members. `PATCH /api/conversations/:conversationId` accepts `teamId` (or `null`), and `GET /api/conversations?teamId=` filters by it. When a conversation moves to a team its assignee is not in, it becomes unassigned. An agent cannot move a conversation of another agent (403).

| Method | Path | Success | Notes |
|---|---|---|---|
| GET | `/api/teams` | 200 `{ teams: [{ id, name, memberIds }] }` | Any staff member. |
| POST | `/api/teams` | 201 `{ team }` | Owner or admin. Body `{ name, memberIds? }`. 409 when the name is taken. |
| PATCH | `/api/teams/:teamId` | 200 `{ team }` | Owner or admin. Body `{ name?, memberIds? }`; `memberIds` replaces the whole list. |
| DELETE | `/api/teams/:teamId` | 204 | Owner or admin. Its conversations stay, without a team. |
| GET, PUT | `/api/business/routing` | 200 `{ routing: { autoAssign, defaultTeamId } }` | Owner or admin. Off by default. `defaultTeamId: null` means everyone. |

With `autoAssign` on, an unassigned conversation goes to a person when it starts in human mode, is handed over by the AI, is escalated, is reopened by the customer or moves to a team. The person is the member of its team (or of the default team, or anyone) who used the app in the last 30 minutes and got one automatically the longest ago. When nobody is there it stays unassigned and everyone is told, as without it. Its `assigned` event has `actorType: 'system'` and `isAutomatic: true`, and the email about a waiting customer still goes to everyone who wants it.

### Setup checklist (#241)

| Method | Path | Success | Notes |
|---|---|---|---|
| GET | `/api/onboarding` | 200 `{ onboarding: { steps, widget, isDismissed } }` | Any staff member. `steps` is `{ brandVoice, rule, article, widget, teammate }`, each true or false. `widget` is `{ firstSeenAt, lastSeenAt, origin }`. |
| PUT | `/api/onboarding/dismissal` | 200 `{ onboarding }` | Owner or admin. Body `{ isDismissed }`. Counts for the whole team. |

The widget step is done when the widget was loaded on a real website: each `GET /api/widget/settings` with an `embedOrigin` is the sign, written at most once an hour to `onboarding_state`. The test chat (opened directly) and `localhost` do not count.

### Labels

Labels belong to a business. Names are unique per business (409 on a duplicate).

| Method | Path | Success | Notes |
|---|---|---|---|
| GET | `/api/labels` | 200 `{ labels: [{ id, name, colorHex }] }` | Sorted by name. |
| POST | `/api/labels` | 201 `{ label }` | Body `{ name, colorHex? }`. Name 1 to 40 characters. `colorHex` defaults to `#4a6cf7`. |
| PATCH | `/api/labels/:labelId` | 200 `{ label }` | Owner or admin. Body `{ name?, colorHex? }`, at least one. 409 when the name is taken. |
| DELETE | `/api/labels/:labelId` | 204 | Owner or admin. Also takes the label off every conversation. |
| PUT | `/api/conversations/:conversationId/labels` | 200 `{ conversation }` | Body `{ labelIds: [...] }` replaces the whole label set. Up to 20 ids. Every label must belong to this business, otherwise 400. |

Every conversation object (single and list) includes `labels: [{ id, name, colorHex }]`, read in the same query.

Every conversation object also includes `lastMessage: { preview, senderType, createdAt }` for the inbox preview, or `null` before the first message. `preview` is the newest message body cut to 200 characters.

### Layout

- `routes/labelsRoutes.js`, `controllers/labelsController.js`, `services/labelsService.js`, `repositories/labelsRepository.js`
- `validation/inboxSchemas.js`
- `utils/labelValues.js`

## Customers (#231)

| Method | Path | Roles | Success | Notes |
|---|---|---|---|---|
| GET | `/api/customers` | any | 200 `{ customers: [{ id, name, email, isBlocked, conversationCount, lastConversationAt, createdAt }], nextCursor }` | Newest first. `search` (2 to 100 characters) matches the name or the email. `limit` (default 20, at most 50) and `cursor`. |
| GET | `/api/customers/:customerId` | any | 200 `{ customer }` | Their conversations: `GET /api/conversations?customerId=`. |

Exporting, deleting and blocking a customer stay with owners and admins.

## Canned responses (#222)

Saved texts a staff member inserts in the reply composer by typing `/` and the shortcut. Inserting only fills the text box: the reply still goes through the Copilot review like any other. There is no endpoint that sends one.

| Method | Path | Roles | Success | Notes |
|---|---|---|---|---|
| GET | `/api/canned-responses` | any | 200 `{ cannedResponses: [{ id, shortcutText, body, createdAt, updatedAt }] }` | Sorted by shortcut. |
| POST | `/api/canned-responses` | owner, admin | 201 `{ cannedResponse }` | Body `{ shortcutText, body }`. The shortcut is 1 to 40 letters, numbers, hyphens or underscores; it is stored lowercase, without the slash, and unique per business (409). The text is 1 to 5000 characters. |
| PATCH | `/api/canned-responses/:cannedResponseId` | owner, admin | 200 `{ cannedResponse }` | One or both fields. |
| DELETE | `/api/canned-responses/:cannedResponseId` | owner, admin | 204 | |

## Staff management: roles and invitations

Roles are `owner` (one per business, created at sign-up, can be handed to an admin; a unique index enforces one), `admin` and `agent`. Owners and admins manage staff and anything that changes what the AI tells customers; agents work the inbox. Each staff member belongs to exactly one business, and `users.email` is globally unique.

| Method | Path | Roles | Success | Notes |
|---|---|---|---|---|
| GET | `/api/users` | any | 200 `{ users }` | Agent picker (see above). |
| POST | `/api/users/invitations` | owner, admin | 201 `{ invitation, invitationLink? }` | Body `{ email, role }`, role `admin` or `agent`. 409 when the email is already staff here, or cannot be invited (it has an account elsewhere; the message does not say so, #153). Re-inviting an email replaces its open invitation. |
| GET | `/api/users/invitations` | owner, admin | 200 `{ invitations }` | Invitations not accepted yet, newest first, expired ones too (`isExpired`). Never the token (#207). |
| DELETE | `/api/users/invitations/:invitationId` | owner, admin | 204 | Cancels the invitation; its link stops working. 404 when it was already accepted or cancelled. |
| POST | `/api/users/invitations/:invitationId/resend` | owner, admin | 201 `{ invitation, invitationLink? }` | Same email and role, new link and expiry; the old link stops working. Answers like creating one. |
| POST | `/api/users/ownership-transfer` | owner | 200 `{ newOwner, formerOwner }` | Body `{ userId, password }`. The admin becomes the owner and the owner becomes an admin, in one transaction. The new owner must be an active admin with a confirmed email (409 otherwise), and not while the workspace is scheduled for deletion (409). Wrong password: 403, 5 per 15 minutes. The new owner's sessions end; the former owner stays signed in. |
| PATCH | `/api/users/:userId` | owner, admin | 200 `{ user }` | Body `{ role }`, `admin` or `agent`. Ends all the user's sessions when the role changes. 403 for the owner or yourself. |
| DELETE | `/api/users/:userId` | owner, admin | 204 | Deletes the user and their sessions; their conversations become unassigned. 403 for the owner or yourself. |
| POST | `/api/conversations/:conversationId/hand-to-ai` | any, or owner and admin when `handBackPolicy` is `managers_only` | 200 `{ conversation }` | Q8. Any staff member may always take over (`/takeover`). See "Conversation state machine". |

A wrong role gets 403 `You do not have permission to do this.` An id from another business gets 404, the same as an unknown id.

### Invitations

- **Token:** 32 random bytes, base64url, valid 7 days. Only its SHA-256 hash is stored (`user_invitations.token_hash`).
- **Link:** `{STAFF_APP_BASE_URL}/accept-invitation#token=...`. The token is in the URL fragment, so browsers never send it to a server or in a `Referer` header. `STAFF_APP_BASE_URL` defaults to the first `CORS_ALLOWED_ORIGINS` entry.
- **Delivery:** no mail provider is chosen yet. `services/invitationMailService.js` is the mail port; its default adapter sends nothing and the API returns `invitationLink` to the inviter. A real adapter (`setInvitationMailer`) returns `isLinkReturnedToInviter: false`, and the link then stays out of the response.
- **Accepting** is single-use: one `UPDATE ... WHERE accepted_at IS NULL AND expires_at > now()` claims the invitation inside the same transaction that creates the user, so two simultaneous accepts cannot both succeed. Unknown, used and expired tokens all get the same 400.

Live Socket.IO connections of a removed or re-roled user are not cut yet (#50). Their REST requests fail at once.

### Layout

- `middleware/requireRoleMiddleware.js`: `requireRoleMiddleware(allowedRoles)`, placed after `requireSessionMiddleware`. Use it with `STAFF_MANAGER_ROLES` from `utils/userRoles.js` on every new configuration, rules, knowledge or widget-settings write route.
- `middleware/requireRoleToHandBackToAiMiddleware.js`, `validateAcceptInvitationMiddleware.js`
- `services/usersService.js`, `services/ownershipTransferService.js`, `repositories/userInvitationsRepository.js`
- `validation/workspaceSchemas.js`
- `db/migrations/021_single_owner.sql`: one owner per business
- `db/migrations/002_user_invitations.sql`

## Visitor origin (geo detection)

Agents see the visitor's country as `origin` on every conversation object. It is stored once, when the visitor's first message creates the conversation.

- **Source:** the website's rewrite for `POST /api/widget/sessions` (`frontend/vercel.json`) adds `?country=ES`, taken from the country header its host sets. The API accepts only codes in `src/data/countries.js`, because anyone can send this value.
- **Details:** name, region, languages and currencies come from the same file (Unicode CLDR). The flag address is built from the checked code on `https://flagcdn.com/`.
- **Privacy:** no network call is made. The visitor's IP address is not stored and not sent to anyone.
- **Local development:** there is no rewrite, so the status is `unavailable`. Add `?country=ES` to the request to try it.

| `origin.status` | Meaning |
|---|---|
| `detected` | Country known. |
| `unavailable` | No country, or not a known one. The chat still starts. |
| `not_attempted` | Conversations created by staff keep this status. |
| `private_address` | Only on older conversations, from when the IP address was looked up. |

`origin` shape: `{ status, countryCode, countryName, region, flagImageUrl, languages: [string], currencies: [{ code, name, symbol }], detectedAt }`. Visitors never see it.

Layout: `services/geoOriginService.js`, `data/countries.js`, stored with `repositories/conversationsRepository.js` (`updateConversationOrigin`).

## Background jobs (#37)

Slow or unreliable work (AI calls, geo lookups, cleanup) runs as jobs, never inside an HTTP request. The queue is one PostgreSQL table, `jobs` (`db/migrations/007_job_queue.sql`), so it needs no new infrastructure.

**Enqueue in the same transaction as the write that needs the job** (outbox pattern). Pass the transaction client:

```js
await runInTransaction(async (client) => {
  const { message } = await appendMessageInTransaction(client, { ... })
  await enqueueJob(client, { queueName: 'autopilot_reply', businessId, payload: { messageId: message.id }, dedupeKey: conversationId })
})
```

The job commits or rolls back with the message. `NOTIFY` wakes the workers, and Postgres sends it only on commit.

| Feature | How |
|---|---|
| Claiming | `FOR UPDATE SKIP LOCKED`, by `priority` (lower first), then `run_at`. |
| Wake-up | `LISTEN jobs_queued`, plus a poll every 5 s for delayed jobs and missed notifications. |
| Retries | Exponential backoff with jitter (per queue: base 1 s, max 5 min). `maximumAttemptCount` per job (default 5). |
| Poison jobs | After the last attempt, or on a `PermanentJobError` or `NotFoundError`: `failed`, kept with `last_error`. |
| Dead workers | Each claim takes a lease (`locked_until`, the queue's `timeoutMilliseconds`). A reaper puts back running jobs whose lease ended. A new `lease_token` per claim stops a late worker from overwriting the result. |
| Dedupe | `dedupeKey`: at most one queued or running job per (queue, business, key). A second enqueue returns the existing job with `isDuplicate: true`. |
| Delays | `runAt`. |
| Bulkheads | Per-queue `concurrency` in each worker, and `perBusinessConcurrency` across workers. The tenant cap is soft with several workers. |
| Cancel | `cancelQueuedJobs` and `supersedeQueuedJobs` (filters: business, queues, `dedupeKey`, `payloadContains`) in the caller's transaction. Running jobs are not touched: their handler re-checks the state. |
| Shutdown | `worker.stop()` stops claiming, waits for running jobs, then gives the unfinished ones back without counting the attempt. |

Handlers may run a job more than once (a worker can die after the work but before recording it). Make each one idempotent, for example with a unique key on what it writes (`messages.ai_run_id`).

**Running the worker:** `JOB_WORKER_IN_PROCESS=true` runs it inside the API process (Phase 1, one instance; the default when the variable is unset), or `npm run worker` (`src/worker.js`, the worker role) with `JOB_WORKER_IN_PROCESS=false` in the API. Live events then travel through Postgres `LISTEN/NOTIFY` (`realtime/realtimeCluster.js`, `@socket.io/postgres-adapter`); each process uses two extra database connections for it. Several API instances need `REALTIME_SHARED=true`, and sticky sessions if clients use long-polling. Without a worker no Copilot review finishes and the AI never replies. Both start from the same container. Services ask for work through `src/jobs/jobRequests.js` or `jobQueue.js`. Queues are registered in `src/jobs/jobHandlers.js`: `draft_review` (#42) and `autopilot_reply` (#44).

**Why not a library:** graphile-worker and pg-boss both enqueue inside a transaction, but neither has a per-tenant in-flight cap. Neither can cancel or supersede by business or conversation without querying its own internal tables. Both also manage their own schema outside `db/migrations`. One table fits the raw-SQL style and the tenant rules. Switching later stays possible: callers only use `enqueueJob`, `cancelQueuedJobs` and `supersedeQueuedJobs`.

Layout: `jobs/jobQueue.js` (enqueue and cancel API), `jobs/jobWorker.js` (worker), `jobs/jobHandlers.js` (queue registry), `repositories/jobsRepository.js` (SQL), `worker.js` (entry point). Tests: `tests/jobs.test.js`, including a real `SIGKILL` of a worker process in the middle of a job.

## Languages (#219)

**Knowledge search** follows each article's `language` (two letters). The stored search vector uses the text search configuration of that language (migration 042, function `knowledge_search_config`, mirrored in `src/utils/textSearchConfig.js`: `ca da de el en es fi fr hu id it nl no pt ro ru sv tr`), and `simple` (exact words, no stemming) for any other language. A query is read once per language, so the index is still used, for the staff search and for the AI. When the customer's language is known, an article in it ranks half as high again; articles in other languages can still be found.

**The customer's language** is kept on the conversation (`conversations.language`, two letters, or `null`). It starts from the browser (`Accept-Language` when the chat starts) and is updated from the `language` the AI returns with each reply (prompt `autopilotReply.v3`: reply in the language of the customer's latest message, translating rules and articles). A value that is not a two-letter code is dropped, so model text never reaches the column.

**The hand-over message** the customer gets when the AI passes the conversation to a person is fixed platform text in `en es ca fr de it pt` (`holdingMessageFor` in `src/autopilot/escalationPolicy.js`), English for any other language or when none is known. It is chosen with the language the AI just read, otherwise the one on the conversation.

## Signed customer identity (#217)

A business can make a secret (owners and admins): `POST /api/business/identity-verification/secret` returns it once (`{ identityVerification: { secret, createdAt, rotatedAt } }`); posting again replaces it and the old signatures stop working. `GET /api/business/identity-verification` returns only `{ isEnabled, createdAt, rotatedAt }`, and `DELETE .../secret` turns it off. Creating, replacing and removing it are written to the audit log, without the secret.

The website's server signs the id of the signed-in customer: `userHash = hex(HMAC-SHA256(secret, userId))`. The widget sends `userId` and `userHash` in `POST /api/widget/sessions`. A right signature makes the chat verified (`isIdentityVerified: true` in the answer): the customer is the one with that id (`customers.external_id`) in every chat, and `conversations.is_customer_verified` is set. A missing, wrong or malformed signature is not an error: the visitor chats as before, unverified, and the id is ignored, so nobody can join another customer's history by typing their id. The name and email sent next to the id are not signed, so they only fill a new customer and never change a known one.

Customer data (orders, account) may be used only for verified conversations: `readVerifiedCustomerId({ businessId, conversationId })` in `services/identityVerificationService.js` returns the customer's id in the business's own system, or `null`. The staff conversation view has `isCustomerVerified` and `customerExternalId` (null unless verified). The secret is stored as is, because the server must recompute the signature; it is never returned after it is made, and never exported or logged.

## Analytics (#215)

`GET /api/analytics?from=2027-03-01&to=2027-03-31` (owners and admins; UTC days, both included; default the last 30 days, at most 366) returns exact counts for that range: `volume` (`created`, `resolved`, and a row per day), `firstReplySeconds` and `resolutionSeconds` (`measured`, `median`, `p90`; the first reply is the first message of the AI or a person, system messages do not count), `resolvedBy` (`aiOnly`, `withPerson`, by whether a person wrote in the conversation), `escalations` (total and `reasons` by the autopilot's code, with a plain label; hand-overs by a team member are `staff`, older ones `unknown`), `rules` (`followed`: replies that followed each business rule, `keywordsMatched`), `reviewBypasses`, `csat` (ratings given in the range, average, count per score) and `aiUsage` (calls, failed calls, tokens, per day). The cost in dollars is what the platform pays and is not shown to the business.

Two facts are recorded since migration 040, so older ranges have no rule counts and their hand-overs show as `unknown`: a `rule_used` event (`{ ruleIds }`) when an AI reply followed business rules, and `escalationCode` (and `escalationKeyword` for a keyword rule) in the details of the hand-over event.

## Audit log (#211)

`GET /api/audit-log` (owners and admins) lists what happened in the workspace, newest first: `{ events: [{ id, action, actor: { id, name } | null, targetType, targetId, details, createdAt }], nextCursor }`. Filters: `action` (exact, such as `team.role_changed`, or the kind before the dot, such as `team`), `actorUserId`, `from` and `to` (dates), `cursor` and `limit` (1 to 100, default 50).

| Action | Written when |
|---|---|
| `auth.signed_in` | A staff member signs in. Failed attempts are not recorded: they have no person to name. |
| `auth.password_changed`, `auth.password_reset`, `auth.email_changed` | The person changed it, used a reset link, or changed their sign-in email. |
| `team.invitation_sent` (`details.role`), `team.invitation_cancelled`, `team.invitation_accepted` | Invitations, including a new link sent again. |
| `team.role_changed` (`details.previousRole`, `details.newRole`), `team.member_removed`, `team.ownership_transferred` | Team changes. |
| `business.updated` (`details.fields`: the names, not the values), `business.widget_key_rotated`, `widget.settings_changed`, `ai.settings_changed`, `ai.settings_restored` (`details.restoredVersionNumber`) | Settings. What changed in the AI settings and rules is in the configuration history. |

The event is written inside the transaction of the action, with `services/auditLogService.js` (`recordAuditEvent`): both exist or neither does. It holds ids and small facts only, never a name, an email, a key or a link. The table is append-only (an `UPDATE` is refused) and rows older than 2 years are deleted by the maintenance sweep, with the data request log. IP addresses are not stored. Data requests (exports, deletions, retention) have their own log, shown on the Data and privacy page.

## Online shop orders (#218)

A business connects its Shopify store with an Admin API access token (scope `read_orders`):
`PUT /api/business/integrations/ecommerce` with `{ shopDomain, token }` (owners and admins; `GET` shows the state,
`DELETE` disconnects). The token is checked against the shop, then stored encrypted (AES-256-GCM, key
`INTEGRATION_ENCRYPTION_KEY`) and never returned. Without the key the feature is off.

`GET /api/conversations/:id/orders` returns the latest orders of the conversation's customer, only when the chat was
verified by the website (#217): the signed customer id must be the Shopify customer id. The same orders (no address,
email or phone) are given to the autopilot as data (prompt `autopilotReply.v4`). Other shop platforms are one more
adapter behind `src/integrations/ecommerce/ecommerceProvider.js`.
