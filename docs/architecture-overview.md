# Zenvyro architecture overview

High-level diagrams of how Zenvyro works today. For the detailed design (API reference, full ER diagram, planned AI flows), see [system-design.md](system-design.md).

1. [The big picture](#1-the-big-picture)
2. [Inside the backend: layers](#2-inside-the-backend-layers)
3. [Two kinds of users, two ways to log in](#3-two-kinds-of-users-two-ways-to-log-in)
4. [A message's journey](#4-a-messages-journey-visitor-writes-agent-replies)
5. [The data model](#5-the-data-model-tables-in-use-today)
6. [Conversation lifecycle](#6-conversation-lifecycle)

---

## 1. The big picture

```mermaid
flowchart LR
    Visitor["🧑 Website visitor"]
    Agent["🎧 Support agent"]

    subgraph Browser["Browser"]
        Loader["zenvyro-widget.js<br/>loader on the shop's site"]
        Widget["Chat widget<br/>iframe at /widget"]
        Inbox["Agent inbox<br/>React app at /agent"]
    end

    subgraph Backend["Node.js server on port 4000"]
        API["REST API<br/>Express 5"]
        Live["Live updates<br/>Socket.IO"]
    end

    DB[("PostgreSQL")]
    Geo["Geo-IP services<br/>ipwho.is + REST Countries"]

    Visitor --> Loader --> Widget
    Agent --> Inbox
    Widget -- "HTTP, chat token" --> API
    Inbox -- "HTTP, login cookie" --> API
    Widget <-. "live messages" .-> Live
    Inbox <-. "live messages" .-> Live
    API --> DB
    Live --> DB
    API -- "where is the visitor?" --> Geo
```

## 2. Inside the backend: layers

```mermaid
flowchart TB
    Req["Incoming request"] --> Routes
    Routes["Routes<br/>which URL goes where"] --> MW
    MW["Middleware<br/>1. Is the caller logged in?<br/>2. Is the input valid?"] --> Ctrl
    Ctrl["Controllers<br/>read the request, send the response"] --> Svc
    Svc["Services<br/>business rules and transactions"] --> Repo
    Repo["Repositories<br/>raw SQL only"] --> DB[("PostgreSQL")]
    Ctrl -- "after the save is committed" --> Pub["Realtime publisher"]
    Pub --> Sock["Socket.IO rooms"]
    Err["Error handler<br/>turns errors into JSON"]
    Ctrl -. "on error" .-> Err
```

## 3. Two kinds of users, two ways to log in

```mermaid
flowchart LR
    subgraph Staff["Staff: owner, admin, agent"]
        S1["Sign in with email and password"] --> S2["Server stores the SHA-256 hash<br/>of a random token in 'sessions'"]
        S2 --> S3["Browser keeps the token<br/>in an HttpOnly cookie for 3 days"]
    end
    subgraph Visitors["Website visitor: anonymous"]
        V1["Widget sends the public widget key"] --> V2["Server creates customer, conversation<br/>and a 'widget_sessions' row"]
        V2 --> V3["Widget keeps the token in localStorage<br/>for 30 days, sent as a Bearer header"]
    end
    S3 --> Rooms1["Socket joins room business:ID<br/>and any conversation it opens"]
    V3 --> Rooms2["Socket joins only its own<br/>room conversation:ID"]
```

## 4. A message's journey: visitor writes, agent replies

```mermaid
sequenceDiagram
    autonumber
    participant V as Visitor widget
    participant API as Express API
    participant DB as PostgreSQL
    participant WS as Socket.IO
    participant A as Agent inbox

    V->>API: POST /api/widget/sessions with widget key
    API->>API: Look up the visitor's country, up to 6s
    API->>DB: One transaction: customer + conversation + session
    API-->>V: chat token
    API->>WS: conversation:created to the business room

    V->>API: POST /api/widget/messages
    API->>DB: Lock conversation, reopen if resolved, save message
    API->>WS: message:created to the conversation room
    WS-->>A: new message appears if the agent has the chat open

    A->>API: POST /api/conversations/:id/messages
    API->>DB: Lock row, refuse if resolved, save message
    API->>WS: message:created
    WS-->>V: reply appears live
```

## 5. The data model: tables in use today

```mermaid
erDiagram
    BUSINESSES ||--o{ USERS : employs
    BUSINESSES ||--o{ CUSTOMERS : has
    BUSINESSES ||--o{ CONVERSATIONS : owns
    BUSINESSES ||--o{ LABELS : defines
    USERS ||--o{ SESSIONS : "logs in with"
    CUSTOMERS ||--o{ CONVERSATIONS : starts
    CONVERSATIONS ||--o{ MESSAGES : contains
    CONVERSATIONS ||--o{ CONVERSATION_LABELS : tagged
    LABELS ||--o{ CONVERSATION_LABELS : used
    CONVERSATIONS ||--|| WIDGET_SESSIONS : "visitor access"
    USERS |o--o{ CONVERSATIONS : "assigned to"
```

These tables exist in `backend/db/schema.sql` but no code uses them yet: `teams`, `business_rules`, `knowledge_articles`, `message_verifications`, `ai_events`, `canned_responses`, `internal_notes`. They are reserved for the planned AI and Copilot features.

## 6. Conversation lifecycle

```mermaid
stateDiagram-v2
    [*] --> open : widget chat starts or agent creates it
    open --> pending : agent
    open --> escalated : agent
    pending --> open : agent
    escalated --> open : agent
    open --> resolved : agent, sets resolved_at
    pending --> resolved
    escalated --> resolved
    resolved --> open : visitor writes again, or agent reopens
    note right of resolved : Agents cannot post here until it is reopened
```

## 7. Tenant isolation: the rule for new tables

Every business's data sits in the same tables, so the database must keep one business from reaching another's rows. Application code checks this, and the database enforces it too.

**The rule**
1. Every table that holds business data has `business_id uuid NOT NULL`. Sessions are the exception: they belong to a user, and the user belongs to a business.
2. Every reference from one such table to another is a composite foreign key that includes `business_id`, for example `FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id)`. The parent table has `UNIQUE (business_id, id)`.
3. The only single-column foreign key to tenant data is `business_id` itself, pointing at `businesses(id)`.
4. Use `ON DELETE SET NULL (column)` with the column listed, so the database never clears `business_id`.

**Why**
Single-column keys only confirm that a row exists. A conversation could then point at another business's customer, label or agent, and every query would still succeed. The composite keys make the database reject those links, whatever code path writes them. This matters most for AI workers, which will create new links from model output and background jobs.

**What this means in code**
- Every repository query on a tenant table filters by `business_id`, and every write takes `businessId` from the caller. Messages are written through `insertMessage` and read through `findMessagesPageForConversation`, both of which require it.
- Messages keep their sender in one of two columns: `sender_customer_id` for customers, `sender_user_id` for staff. A constraint ties the column to the sender type. Reads return them as one `senderId`.
- When you add a table, give it `business_id NOT NULL` and composite foreign keys. `backend/tests/tenantIsolation.test.js` checks the schema, so a table that breaks the rule fails the test suite.

**Where it is enforced**
- Migrations `004_tenant_composite_keys.sql` and `005_message_sender_keys.sql` (see `backend/db/migrations/`).
- `backend/db/schema.sql` shows the final state.
- `backend/tests/tenantIsolation.test.js` tries each cross-business link and expects the database to reject it, and checks the schema rules for every table.
