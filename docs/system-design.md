# Zenvyro system design

How the main flows work, in diagrams. A simpler picture is in [architecture-overview.md](architecture-overview.md). The lists that change often live next to the code:

- Endpoints, realtime events and jobs: [backend/README.md](../backend/README.md)
- Tables: [backend/db/schema.sql](../backend/db/schema.sql), generated from the migrations
- Why things are this way: [decision records](adr/README.md)

## 1. Architecture

```mermaid
flowchart LR
    subgraph Clients
        W["Chat widget<br/>iframe on the customer's website"]
        A["Staff app<br/>React"]
        P["Customers' programs"]
    end

    subgraph Api["API process"]
        direction TB
        M["Middleware<br/>session · role · input · rate limit"] --> C["Controllers"]
        C --> S["Services<br/>rules and transactions"]
        S --> REPO["Repositories<br/>SQL"]
        GW["Socket.IO gateway"]
        S -- "publish after commit" --> GW
    end

    subgraph Worker["Job worker (inside the API, or its own process)"]
        direction TB
        J["Job handlers"] --> AI["AI client<br/>timeout · retry · next model · budget"]
        J --> ENF["Rule enforcement<br/>fixed checks + AI review"]
        ENF --> AI
    end

    DB[("PostgreSQL 16<br/>data · job queue · NOTIFY")]
    OR["OpenRouter"]
    EX["Resend · online shop · webhooks"]

    W -- "/api/widget, chat token" --> M
    A -- "/api, login cookie" --> M
    P -- "/api/v1, API key" --> M
    W <-. "live" .-> GW
    A <-. "live" .-> GW
    REPO --> DB
    DB -- "jobs" --> J
    J --> DB
    AI --> OR
    J --> EX
```

- A job is saved in the same transaction as the change that needs it, so none is lost and none runs for a change that failed.
- With more than one process, live events travel through PostgreSQL (`LISTEN` and `NOTIFY`).
- Nothing waits for the AI inside a request.

## 2. The widget starts a session

```mermaid
sequenceDiagram
    autonumber
    actor V as Visitor
    participant Wg as Widget iframe
    participant API as Express API
    participant DB as PostgreSQL
    participant GW as Socket.IO gateway

    Note over V: ▶ START: the visitor opens the store page
    V->>Wg: zenvyro-widget.js injects /widget?key=wk_…
    alt token saved in localStorage (returning visitor)
        Wg->>+API: GET /api/widget/session (Bearer token)
        API->>+DB: find widget_session by SHA-256(token), not expired
        DB-->>-API: session, conversation, newest 50 messages
        API-->>-Wg: 200 {business, conversation, messages}
        Note over Wg: Request ends. On 401 the widget deletes the token and takes the "no token" path
    else no token (new visitor)
        Wg->>+API: POST /api/widget/sessions {widgetKey, name?, email?}
        API->>+DB: find business by widget_key (401 if unknown)
        DB-->>-API: business
        API->>+DB: insert widget_session (country code from the website's host, no IP address)
        DB-->>-API: row created
        API-->>-Wg: 201 {sessionToken, business}
        Note over Wg: Request ends. The token is saved in localStorage.<br/>The inbox shows nothing until the first message (section 3)
    end
    Wg->>GW: connect, auth {widgetSessionToken}
    GW-->>Wg: live from now on, joined to the conversation once it exists
```

## 3. The customer sends a message

```mermaid
sequenceDiagram
    autonumber
    actor V as Visitor
    participant Wg as Widget
    participant API as Express API
    participant DB as PostgreSQL
    participant GW as Socket.IO gateway
    participant Ag as Agent inbox

    Note over V: ▶ START: the visitor presses Send
    V->>Wg: types the message
    Wg->>+API: POST /api/widget/messages {body} (Bearer)
    API->>+DB: BEGIN, lock the conversation, or create customer and conversation (first message)
    opt status = resolved
        API->>DB: set status = open (reopen)
    end
    API->>DB: INSERT message (sender_type = customer), set last_message_at
    DB-->>-API: COMMIT ok
    API-->>-Wg: 201 {message}
    Note over Wg: Request ends
    API->>GW: publish after commit
    GW-->>Wg: message:created (merged by id, no duplicate)
    GW-->>Ag: message:created (if the agent has this thread open)
    GW-->>Ag: conversation:updated → business:{id}
    Note over Ag: ■ END: the inbox moves the conversation to the top
    Note over API: In AI mode a job was saved in the same transaction (section 5)
```

## 4. The agent replies with Copilot

```mermaid
sequenceDiagram
    autonumber
    actor Agent
    participant Ag as Staff app
    participant API as Express API
    participant DB as PostgreSQL
    participant Job as Job worker
    participant LLM as AI provider
    participant Wg as Widget

    Agent->>Ag: write a reply
    Ag->>+API: POST /api/conversations/:id/drafts {body}
    API->>DB: save draft and revision 1, queue the review
    API-->>-Ag: 202 {draft}
    Job->>DB: take the job, load the active rules
    Job->>LLM: review: grammar, policy, tone, suggestion
    LLM-->>Job: verdict
    Job->>DB: store the verdict with the revision
    Job-->>Ag: draft:review_completed
    alt approve
        Ag->>+API: POST /api/drafts/:id/approve {revisionId}
        API->>DB: lock the conversation, check the rules, insert the reviewed text
        API-->>-Ag: 201 {message}
        API-->>Wg: message:created
    else edit
        Ag->>API: POST /api/drafts/:id/revisions {body, baseRevisionId}
        Note over API: a new revision, a new review
    else discard
        Ag->>API: POST /api/drafts/:id/discard
    end
```

The request to send names a revision, never a text ([why](adr/0001-drafts-revisions-approval.md)).

## 5. The AI replies (Autopilot)

```mermaid
sequenceDiagram
    autonumber
    participant Wg as Widget
    participant API as Express API
    participant DB as PostgreSQL
    participant Job as Job worker
    participant LLM as AI provider
    participant Ag as Staff app

    Wg->>+API: POST /api/widget/messages
    API->>DB: save the message and a job for 2 seconds later
    API-->>-Wg: 201 {message}
    Job->>DB: still the newest message, still in AI mode?
    Job->>Job: keyword rules, repeated messages
    Job->>DB: search the knowledge base, read a verified customer's orders
    Job->>LLM: write a reply
    LLM-->>Job: reply, intent, sources, needsHuman
    Job->>LLM: review the reply against the rules
    LLM-->>Job: verdict
    alt supported by an article and within the rules
        Job->>DB: insert the AI message (after checking again)
        Job-->>Wg: message:created
    else anything else
        Job->>DB: mode human, status escalated, a sentence that says why
        Job-->>Wg: a fixed message: a person will help you
        Job-->>Ag: conversation:updated, and a notice
    end
```

All signals that hand over to a person are listed in the [backend README](../backend/README.md#ai-autopilot-ai-replies-in-ai-mode-44).

## 6. Conversation lifecycle

`status` says where a conversation stands, `mode` who answers next. They are separate.

```mermaid
stateDiagram-v2
    [*] --> open: first message
    open --> pending: staff
    pending --> open: staff, or the customer writes
    open --> escalated: staff, or the AI hands over
    pending --> escalated: staff
    escalated --> pending: staff
    escalated --> open: staff, or a staff reply
    open --> resolved: staff
    pending --> resolved: staff
    escalated --> resolved: staff
    resolved --> open: staff, or the customer writes
```

```mermaid
stateDiagram-v2
    [*] --> ai: the default mode of the business is ai
    [*] --> human: the default mode is human
    ai --> human: takeover, hand-over by the AI, or escalated
    human --> ai: hand back
```
