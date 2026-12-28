# Zenvyro

**Zenvyro is an AI customer support platform with business rule enforcement.**

A business embeds the Zenvyro chat widget on its website or app. Customers chat with the business, and every reply, whether written by AI or by a human agent, passes through a compliance layer before it is sent. That layer checks the reply against the company's rules, tone, and grammar, and rewrites it when needed. The rewrite keeps the original intent.

Live: [www.zenvyro.site](https://www.zenvyro.site)

---

## Table of contents

- [Why Zenvyro](#why-zenvyro)
- [How it works](#how-it-works)
- [Key feature: AI message verification](#key-feature-ai-message-verification)
- [System design](#system-design)
- [Data model](#data-model)
- [Security design](#security-design)
- [Tech stack](#tech-stack)
- [Repository layout](#repository-layout)
- [Getting started](#getting-started)
- [What works today](#what-works-today)
- [Documentation](#documentation)

---

## Why Zenvyro

Most AI chat tools answer customers without checking what they promise. Most grammar tools only fix spelling. Zenvyro checks **what a reply promises**.

A reply such as *"we will definitely refund you tomorrow"* can create legal and financial risk for a business, even when it is written politely and spelled correctly. Zenvyro flags that promise, explains which rule it breaks, and suggests a compliant version that still answers the customer's question.

---

## How it works

Zenvyro runs in two operating modes per conversation.

### Mode 1: AI Autopilot

The AI handles the conversation on its own.

1. The customer sends a message.
2. The AI classifies the customer's intent.
3. The AI retrieves relevant articles from the business's knowledge base.
4. The AI checks the company's business rules.
5. The AI generates a reply.
6. The reply passes the rule enforcement layer and is sent.

If the AI is not confident it can resolve the issue, it **escalates the conversation to a human agent**.

### Mode 2: Human Agent Copilot

A human agent writes the reply, and the AI acts as a communication and compliance assistant.

1. The customer sends a message.
2. The agent writes a draft reply.
3. Zenvyro intercepts the draft before it is sent.
4. The AI checks grammar, spelling, tone, and business rules.
5. The AI produces a corrected version and lists the issues it found.
6. The agent **approves, edits, or rejects** the suggestion.
7. Only the approved message is sent to the customer.

Every outgoing message, from AI or human, goes through the same enforcement layer.

---

## Key feature: AI message verification

**Business rules (example):**

- Never promise refunds without checking eligibility.
- Never guarantee delivery dates.
- Always keep a professional and friendly tone.
- Never disclose internal company information.
- Follow the official refund and cancellation policies.

**Agent's original draft:**

> "Don't worry, we will definitely refund you tomorrow. Sorry for the inconvenience, your package should arrive soon."

**Verification result:**

| Check | Result |
|---|---|
| Grammar and spelling | Passed |
| Business policy compliance | Failed (promises a refund and a delivery time) |
| Brand tone | Needs improvement |

**AI-suggested version:**

> "We sincerely apologize for the inconvenience. We would be happy to review your refund request and check its eligibility. Regarding your package, we'll provide you with the latest available delivery information."

The agent reviews this suggestion and can approve it, edit it, or reject it. The rewrite keeps the agent's intention and removes only the risky promises.

---

## System design

```
  Chat widget (iframe) ── HTTP + Socket.IO ──┐
                                             ▼
  Staff app (React) ───── HTTP + Socket.IO ─► Express API ───────► PostgreSQL
                                             │                       ▲
  Customers' programs ─── HTTP /api/v1 ────► │                       │ jobs, NOTIFY
                                             └─► Job worker ─────────┘
                                                   ├─► AI provider (OpenRouter)
                                                   ├─► Email (Resend)
                                                   ├─► Online shop (orders)
                                                   └─► Webhooks
```

| Part | What it does |
|---|---|
| **Chat widget** | A script tag adds an isolated iframe with the chat, in English, Spanish or Catalan. |
| **Staff app** | Inbox with Copilot review, customers, requests, business rules, knowledge base, AI settings, analytics, team and workspace settings. |
| **API** | REST endpoints. Routes check the input, services hold the rules, repositories hold the SQL. |
| **Realtime** | Socket.IO rooms per conversation, per person and per business. Several processes share events through PostgreSQL. |
| **Job worker** | A queue in PostgreSQL for everything slow: AI reviews and replies, emails, webhooks, deletions. It runs inside the API or as its own process. |
| **Rule enforcement** | One review for every reply, of a person or of the AI: grammar, policy and tone, plus fixed checks in code. |

**When an agent replies:** the text is saved as a draft and reviewed. The agent approves the suggestion, edits it or discards it. Only an approved text reaches the customer, and the server enforces that.

**When the AI replies:** it searches the knowledge base, writes an answer within the business's rules, and the same review checks it. It hands the conversation to a person when the customer asks for one, when no article supports the answer, or when the review does not pass.

More: [diagrams](docs/system-design.md), [architecture overview](docs/architecture-overview.md) and the [decision records](docs/adr/README.md).

---

## Data model

Every table with business data has a `business_id`, and links between tables include it, so the database refuses a link across businesses ([why](docs/adr/0002-tenant-keys.md)). The database also hides other businesses' rows while the app works for one ([row-level security](docs/adr/0009-row-level-security.md)). The full schema is in [backend/db/schema.sql](backend/db/schema.sql), generated from the migrations.

| Tables | What they hold |
|---|---|
| `businesses`, `users`, `sessions`, `user_invitations` | Workspaces, staff with the role `owner`, `admin` or `agent`, and their sessions |
| `customers`, `widget_sessions` | Visitors of a business and their chat sessions |
| `conversations`, `messages`, `conversation_events`, `internal_notes` | Chats, what happened in them, and private notes |
| `message_drafts`, `message_draft_revisions` | Replies of staff, with every review |
| `business_rules`, `knowledge_articles`, `business_ai_settings`, `business_config_versions` | What the AI follows, with a numbered history |
| `ai_runs` | One row per AI call: purpose, status, tokens, cost, time |
| `teams`, `labels`, `canned_responses`, `action_requests` | How the team organises its work |
| `api_keys`, `webhook_endpoints`, `business_integrations` | Links to other systems |
| `jobs`, `audit_log` | The queue, and who changed what |

---

## Security design

- **No JWT.** Sessions are random opaque tokens.
- The session token is stored in an **HttpOnly, SameSite=Lax cookie** for 3 days. It is marked `Secure` in production.
- The database stores only the **SHA-256 hash** of the token. A database leak does not expose working sessions.
- Expired or deleted sessions are rejected, and the cookie is cleared.
- Sign-in returns the same error for an unknown email and a wrong password, so attackers cannot tell which emails are registered.
- Passwords are hashed with bcrypt.
- All SQL is parameterised.
- Error responses never include SQL or stack details.

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19 and Vite, React Router, CSS modules with design tokens, `socket.io-client`, `lucide-react` icons |
| Backend | Node.js and Express 5 |
| Realtime | Socket.IO |
| Database | PostgreSQL 16, accessed with `pg` using raw SQL |
| Hosting | Vercel (frontend), Docker Compose on a VM (backend) |
| Testing | Jest and Supertest against a real PostgreSQL test database |
| Browser tests | Playwright |
| API collection | [Postman](postman/README.md) |
| AI | OpenRouter, or a mock that needs no network |
| Monitoring | OpenTelemetry to Grafana Cloud |

---

## Repository layout

```
backend/     Express API, job worker, migrations and tests   (backend/README.md: every endpoint and event)
frontend/    React app: home page, staff app, chat widget    (frontend/README.md: routes and components)
docs/        Deployment, backups, email, monitoring, data requests, migrations, decision records
postman/     API collection
proxy/       HTTPS proxy of the server
observability/   Collector settings and dashboards
scripts/     Deployment scripts
```

---

## Getting started

### Prerequisites

- Node.js 22 or newer
- Docker and Docker Compose

### 1. Configure the environment

```bash
cp .env.example .env
```

The example values work on your own computer. Never commit `.env`.

### 2. Start PostgreSQL

```bash
docker compose up -d db db_test
docker compose ps    # wait until the status is "healthy"
```

Postgres is published on host port 3333 (container port 5432), and the test database on 3332. Both must be free on your machine.

### 3. Create the development schema and seed data

Run this from `saas/`. Both commands can be run again safely:

```bash
docker compose run --rm migrate
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < backend/db/seed.sql
```

The first one applies every file in `backend/db/migrations/` that the database does not have yet ([docs/migrations.md](docs/migrations.md)). The seed creates the **Acme Shoes** demo business with the widget key `wk_ace5ace5ace5ace5ace5ace5ace5ace5`.

### 4. Run the backend tests

```bash
cd backend
npm install
npm test
```

The tests run against the `saad_test` database and apply the missing migrations themselves.

### 5. Start the API

```bash
cd backend
npm run dev
```

The API and the Socket.IO server listen on `http://localhost:4000`. `CORS_ALLOWED_ORIGINS` in `.env` must include `http://localhost:5173` for the frontend. See the [backend README](backend/README.md) for the full endpoint and event reference.

### 6. Start the frontend

```bash
cd frontend
cp .env.example .env      # already holds the seeded Acme Shoes widget key
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` and `/socket.io` to the backend, so the session cookie works in development. See the [frontend README](frontend/README.md) for routes, env vars and components.

### 7. Try the full flow

1. Sign up at `/sign-up`. This creates a business and its owner. With `EMAIL_PROVIDER` empty you are signed in at once.
2. Open **Install widget** and then **Open a test chat**. Send a message as a visitor.
3. Answer it from the inbox. The reply appears in the chat at once.

With `AI_PROVIDER=mock` no text leaves your computer, and every AI answer is a fixed text. For real answers set `AI_PROVIDER=openrouter`, a key and a model (see `.env.example`).

> `docker compose up` starts the database, applies the migrations and then starts the API. Then only the frontend runs outside Docker.

---

## What works today

- **Chat widget:** one script tag, own colours and texts, opening hours, privacy notice, help tab, rating, signed customer identity, and an email when a reply was missed.
- **Inbox:** live messages, Copilot review, takeover and hand back, assignment, teams, labels, search, notes, canned responses, unread counts and notifications.
- **AI Autopilot:** answers from the knowledge base and from the customer's own orders, within the rules, with a hand-over to a person and a short summary for them.
- **Requests:** refunds and cancellations that an owner or admin approves. A person carries them out, Zenvyro never moves money.
- **Workspace:** roles, invitations, two-step sign-in, configuration history with restore, analytics, activity log, AI limits.
- **Data protection:** export, deletion and blocking of a customer, retention, and deletion of the workspace ([docs/data-requests.md](docs/data-requests.md)).
- **For developers:** API keys for a read-only API, and signed webhooks.

Still open: the legal texts (`/privacy`, `/terms`), and billing. The app is in English, Spanish and Catalan. See the [issues](https://github.com/hamdiheb/Zenvyro/issues).

---

## Documentation

| Read | For |
|---|---|
| [backend/README.md](backend/README.md) | Endpoints, realtime events, jobs, AI |
| [frontend/README.md](frontend/README.md) | Routes, components, design tokens |
| [docs/system-design.md](docs/system-design.md), [docs/architecture-overview.md](docs/architecture-overview.md) | Diagrams |
| [docs/adr](docs/adr/README.md) | Why the big decisions were made |
| [docs/deployment.md](docs/deployment.md), [docs/backups.md](docs/backups.md), [docs/observability.md](docs/observability.md), [docs/email.md](docs/email.md) | Running it |
| [docs/migrations.md](docs/migrations.md) | Changing the database |
| [docs/data-requests.md](docs/data-requests.md) | Personal data: export, deletion, retention |

Older documents, kept for their history: [Plan.md](Plan.md) (first product brief), [ROADMAP.md](ROADMAP.md) (first plan) and [ARCHITECTURE_REVIEW_AND_SCALABILITY_ROADMAP.md](ARCHITECTURE_REVIEW_AND_SCALABILITY_ROADMAP.md) (review before most of this was built). They do not describe the product as it is now.
