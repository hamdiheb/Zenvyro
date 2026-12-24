# Zenvyro MCP server: diagrams

Visual companion to [README.md](README.md). Status: **built** (agreed on 05/12/2026), not yet deployed to the VM.

GitHub renders each `mermaid` block below as a diagram.

## 1. Overview

What the MCP server is, who uses it and what it returns.

```mermaid
mindmap
  root((zenvyro MCP))
    Purpose
      AI agents look up a business's rules by name
      Returns exactly what Zenvyro's AI enforces
    Client
      Claude Code
    Tools
      search_businesses
      get_business_rules
    Transports
      stdio for the dev team
      Streamable HTTP for the public
    Access
      Public, any caller, any business
      Enabled rules only
      Shared key in the URL
      60 requests per minute per IP
    Data
      businesses
      business_config_versions
      mcp_requests log
      Read-only Postgres role
    Language
      English only
```

## 2. System architecture

```mermaid
flowchart LR
    subgraph DEV["Developer machine"]
        CC["Claude Code"]
        STDIO["zenvyro-local<br/>stdio server<br/>(backend/src/mcp)"]
    end

    subgraph VERCEL["Vercel"]
        FE["https://&lt;vercel-domain&gt;<br/>frontend/vercel.json"]
        RW["Rewrite<br/>/mcp/:path* to VM :4100"]
    end

    subgraph VM["Google VM 35.184.116.158"]
        API["Existing API container"]
        MCP["MCP container :4100<br/>Streamable HTTP<br/>stateless, JSON responses"]
        PG[("Postgres :3333")]
    end

    CC -- "stdio" --> STDIO
    STDIO -- "read-only role<br/>DB URL from env var" --> PG

    CC -- "HTTPS<br/>/mcp/&lt;key&gt;" --> FE
    FE --> RW
    RW -- "HTTP" --> MCP
    MCP -- "read-only role" --> PG
    API --> PG

    classDef built fill:#15d4be,stroke:#000,color:#fff
    classDef infra fill:#00b5e2,stroke:#000,color:#fff
    class STDIO,MCP,RW built
    class PG,API,FE infra
```

Teal boxes are the pieces the MCP server adds. Blue boxes already existed.

## 3. Code structure

One shared query layer, two entry points. Both entry points register the same tools.

```mermaid
flowchart TB
    SDK["@modelcontextprotocol/sdk<br/>(new dependency)"]

    subgraph MCPDIR["backend/src/mcp/"]
        TOOLS["Tool definitions<br/>search_businesses<br/>get_business_rules"]
        QL["Shared query layer<br/>partial, case-insensitive match<br/>cap of 5 + refine note<br/>enabled rules from active snapshot"]
        E1["stdio entry point"]
        E2["HTTP entry point<br/>key check, rate limit, logging"]
    end

    E1 --> TOOLS
    E2 --> TOOLS
    TOOLS --> QL
    SDK -.-> E1
    SDK -.-> E2
    QL --> DB[("Postgres<br/>read-only role")]
    E2 -- "INSERT log row" --> DB
```

## 4. Remote request flow

Every request through the public URL goes through the same three checks before a tool runs.

```mermaid
sequenceDiagram
    autonumber
    actor Dev as Claude Code user
    participant CC as Claude Code
    participant V as Vercel rewrite
    participant M as MCP container :4100
    participant DB as Postgres (read-only role)

    Dev->>CC: "What are Acme's rules?"
    CC->>V: POST https://<vercel-domain>/mcp/<key>
    V->>M: forward to https://api.zenvyro.site:8443/mcp/<key> (via Cloudflare and the VM proxy)
    M->>M: 1. check key in URL against env variable
    alt key wrong
        M-->>CC: rejected
    end
    M->>M: 2. rate limit, IP read from x-forwarded-for
    alt over 60 requests per minute
        M-->>CC: rate limited
    end
    M->>DB: 3. INSERT into mcp_requests (time, tool, query, IP, result count)
    M->>DB: SELECT businesses + active config snapshot
    DB-->>M: matching rows
    M-->>V: JSON response (no long-lived stream)
    V-->>CC: JSON response
    CC-->>Dev: answer with the business's rules
```

## 5. Local (stdio) flow

```mermaid
sequenceDiagram
    autonumber
    participant CC as Claude Code
    participant S as zenvyro-local (stdio)
    participant DB as Postgres on VM :3333

    CC->>S: start process from .mcp.json
    Note over S: database URL from an environment variable,<br/>no password committed
    CC->>S: tools/call get_business_rules { name }
    S->>DB: SELECT as read-only role
    DB-->>S: rows
    S-->>CC: businesses with their enabled rules
```

## 6. Tool logic

Both tools share the same matching and cap.

```mermaid
flowchart TD
    IN["Input<br/>search_businesses: query<br/>get_business_rules: name"] --> MATCH["Find businesses whose name contains the input<br/>partial, case-insensitive<br/>'acme' matches Acme Ltd and Acme Plumbing"]
    MATCH --> ANY{"Any match?"}
    ANY -- "No" --> NONE["'No business found' message<br/>(not an error)"]
    ANY -- "Yes" --> CAP["Keep at most 5"]
    CAP --> MORE{"More than 5 matched?"}
    MORE -- "Yes" --> NOTE["Add note: X more matched, refine your search"]
    MORE -- "No" --> WHICH
    NOTE --> WHICH{"Which tool?"}
    WHICH -- "search_businesses" --> OUT1["For each business:<br/>name, slug, signup date,<br/>active config version, enabled rule count"]
    WHICH -- "get_business_rules" --> SNAP["Read active snapshot<br/>businesses.active_config_version_id"]
    SNAP --> FILTER["Keep enabled rules only"]
    FILTER --> OUT2["For each business:<br/>business fields + rules<br/>(title, description, severity)"]
```

Businesses with the same name are all returned, each labelled with its business fields so they can be told apart.

## 7. Data model

Only the tables and fields the plan names are shown.

```mermaid
erDiagram
    businesses ||--o{ business_config_versions : "has versions"
    businesses ||--|| business_config_versions : "active_config_version_id"

    businesses {
        string name "partial match target"
        string slug
        timestamp created_at "signup date"
        ref active_config_version_id "points to the active snapshot"
    }

    business_config_versions {
        int version_number "returned as config version"
        rules rules "title, description, severity, enabled"
    }

    mcp_requests {
        timestamp time
        string tool
        string query
        string ip_hash "keyed hash, never the IP"
        int result_count
    }
```

### Read-only role permissions

```mermaid
flowchart LR
    ROLE(["MCP read-only Postgres role"])
    ROLE -- "SELECT" --> B[("businesses")]
    ROLE -- "SELECT" --> C[("business_config_versions")]
    ROLE -- "INSERT" --> L[("mcp_requests")]
    ROLE -. "no access" .-x O[("all other tables")]
```

## 8. Claude Code setup

```mermaid
flowchart LR
    F[".mcp.json<br/>(repo root, committed)"]
    F --> R["zenvyro<br/>remote URL with the public key"]
    F --> L["zenvyro-local<br/>stdio server"]
    R --> P["https://&lt;vercel-domain&gt;/mcp/&lt;key&gt;"]
    L --> E["DB URL from env variable<br/>MCP_DATABASE_URL"]
    K["Key rotation:<br/>change MCP_PUBLIC_KEY on the VM,<br/>docker compose up -d mcp,<br/>update .mcp.json"] -.-> R
```

## 9. Tests

```mermaid
flowchart TB
    subgraph UNIT["Unit tests: backend/tests/ (npm test), mocked database"]
        U1["Matching, cap of 5, refine note"]
        U2["Enabled-only filtering, output shape"]
        U3["Key check, rate limit, logging"]
        U4["Read-only role permissions"]
    end
    subgraph LIVE["Live tests: backend/tests-live/ (npm run test:mcp-live)"]
        L1["Through the stdio server"]
        L2["Through the public /mcp URL"]
        L3["Read-only: check response shape<br/>against existing businesses,<br/>never write data"]
    end
    UNIT --> LIVE
```

## 10. Phases and branch flow

```mermaid
flowchart LR
    P1["Phase 1<br/>Migration (read-only role, log table)<br/>Query layer, both tools<br/>stdio server, unit tests"]
    P2["Phase 2<br/>HTTP service (key, rate limit, logging)<br/>docker-compose service<br/>Vercel rewrite, .mcp.json<br/>live tests"]
    P3["Phase 3<br/>Docs: connecting from Claude Code<br/>and rotating the key"]
    P1 --> P2 --> P3
```

Each phase follows the usual flow:

```mermaid
gitGraph
    commit id: "main"
    branch integration-test
    branch backend
    branch feature
    commit id: "phase work"
    checkout backend
    merge feature id: "PR into backend or frontend"
    checkout integration-test
    merge backend id: "PR into integration-test"
```

## 11. Known risks and deferred work

Accepted for the testing phase, to revisit before wider use.

```mermaid
flowchart LR
    RISKS(("Risks"))
    RISKS --> G["GDPR<br/>IPs hashed before logging, logs kept forever"]
    G --> GF["Done: keyed IP hash. Open: retention period"]
    RISKS --> N["Business notice<br/>rules were private at signup"]
    N --> NF["Fix: update terms and signup notices"]
    RISKS --> PG["Postgres :3333 open to the internet"]
    PG --> PGF["Fix: Google Cloud firewall or SSH tunnel"]
    RISKS --> IP["IP spoofing<br/>:4100 reachable directly,<br/>x-forwarded-for can be faked"]
    IP --> IPF["Fix: HTTPS on the VM<br/>(Caddy or nginx) with a subdomain"]
    RISKS --> OA["Claude.ai connectors and OAuth"]
    OA --> OAF["Out of scope:<br/>Claude Code is the supported client"]
```
