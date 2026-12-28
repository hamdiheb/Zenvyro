# Observability (Grafana Cloud)

Traces, metrics and logs from production go to Grafana Cloud. Nothing changes in development or tests: telemetry is off unless `OTEL_EXPORTER_OTLP_ENDPOINT` is set, and logs stay plain console output unless `LOG_FORMAT=json`.

## How it fits together

```
API container (node --import src/observability/telemetry.js)
  traces + metrics ──OTLP http──> alloy:4318 ─┐
  JSON logs on stdout ──Docker──> Alloy ──────┤
Browser (Faro) ──> POST /api/telemetry/web ──> alloy:12347 ─┤
VM /proc, /sys ─────────────────> Alloy ──────┼──OTLP──> Grafana Cloud: Tempo (traces), Mimir (metrics), Loki (logs)
Postgres (db:5432) ─────────────> Alloy ──────┘
```

- **Grafana Alloy** runs on the VM as the `alloy` service of `docker-compose.prod.yml` (profile `observability`), configured by [`observability/alloy/config.alloy`](../observability/alloy/config.alloy). The deploy starts it when `GRAFANA_CLOUD_API_TOKEN` is set in `.env`.
- **Traces**: every HTTP request (Express route), every Postgres query (statement text without values) and outgoing HTTP calls (OpenRouter). Health checks are not traced; query strings are not recorded.
- **Metrics**
  - HTTP: `http_server_request_duration_seconds` by route, method and status.
  - Node runtime: event loop delay and utilisation, heap, GC.
  - Jobs: `zenvyro_jobs_attempts_total` (queue, outcome: succeeded, obsolete, retry, failed, lease_lost), `zenvyro_jobs_attempt_duration_seconds`, `zenvyro_jobs_queued`, `zenvyro_jobs_running`, `zenvyro_jobs_oldest_ready_age_seconds`.
  - AI: `zenvyro_ai_calls_total` (purpose, tier, model, status, error_code), `zenvyro_ai_call_duration_seconds`, `zenvyro_ai_tokens_total` (purpose, model, direction).
  - Realtime: `zenvyro_realtime_connections` (staff, visitor).
  - Chat visitors: `zenvyro_chat_conversations_started_total` (channel, country: two-letter code or `unknown`), `zenvyro_chat_messages_total` (sender: customer, ai, agent), `zenvyro_autopilot_outcomes_total` (outcome: answered, escalated; code: the escalation policy's code or `none`). Counted from committed events (`withEventMetrics` around the realtime publisher).
  - VM: CPU, memory, disk, network (`node_*`). Postgres: connections, transactions, locks, size (`pg_*`).
  - AI cost: `zenvyro_ai_cost_usd_total` (purpose, tier, model), in US dollars as OpenRouter reports it.
  - No metric carries a business, user, customer or conversation id: per-tenant AI cost comes from the `ai_runs` table.
- **Logs**: the API writes one JSON object per line (`level`, `message`, `trace_id`, `span_id`, error name, message and stack). Alloy reads every container's logs and sends them over OTLP like the rest: in Loki, `service_name` (the compose service) is a label, and `level` is structured metadata, so filter it after the selector: `{service_name="application"} | level="error"`. Postgres error `detail` (which can hold row values) is never logged, nor are request bodies, cookies, tokens or message text. In Grafana, a log line with a `trace_id` links to its trace.

- **Website visitors** (zenvyro.site and the staff app, not the chat widget): Grafana Faro in the browser ([`frontend/src/observability/webTelemetry.js`](../frontend/src/observability/webTelemetry.js)) sends sessions, page views, Core Web Vitals and JavaScript errors to `POST /api/telemetry/web`, which forwards them to Alloy's Faro receiver on the Docker network. In Loki they are `{service_name="zenvyro-web"}`, logfmt lines with `kind` (event, measurement, exception), `event_name` (`session_start`, `page_view`), `event_data_path`, `session_attr_country`, `browser_name`, `browser_mobile` and the vitals (`lcp`, `inp`, `cls`, `fcp`, `ttfb`). Query them with `| logfmt`.
  - Privacy: the browser never calls Grafana Cloud, so the visitor's IP address never reaches it; only the country from Vercel's `x-vercel-ip-country` header is kept. No user is attached, URLs lose query strings and fragments, ids in paths become `:id`, and the session id is random and kept in `sessionStorage` for the tab. No clicks, console output or resource timings are collected. `/widget` (inside clients' websites) is never tracked. The privacy policy should mention this analytics.
  - Off in development. Build with `VITE_WEB_TELEMETRY=off` to remove it.
- **Deploy markers**: the API logs `API started` with its `version` (the commit) at start-up; every dashboard shows these as teal markers.

Code: [`backend/src/observability/`](../backend/src/observability/) (`telemetry.js` SDK bootstrap, `logger.js`, `metrics.js`), [`backend/src/routes/webTelemetryRoutes.js`](../backend/src/routes/webTelemetryRoutes.js).

## Setup (once)

1. In Grafana Cloud, open your stack (**My Account**), **OpenTelemetry** tile > Configure:
   - Create a token there (its policy has `metrics:write`, `logs:write` and `traces:write`).
   - Note the OTLP endpoint and the instance ID. If only `OTEL_EXPORTER_OTLP_HEADERS` is shown, the instance ID is the part before the `:` once decoded: `echo '<text after Basic>' | base64 -d | cut -d: -f1`.
2. On the VM, add to `.env` (next to `docker-compose.yml`):
   ```
   GRAFANA_CLOUD_API_TOKEN=<token>
   GRAFANA_CLOUD_OTLP_ENDPOINT=https://otlp-gateway-prod-<region>.grafana.net/otlp
   GRAFANA_CLOUD_OTLP_USER=<instance id>
   ```
3. The next deploy starts Alloy. To start it now:
   ```bash
   export BACKEND_IMAGE=$(cat .deploy/current-image)
   docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile observability up -d alloy
   ```
   Alloy's debug UI is on the VM at `localhost:12345` (`gcloud compute ssh <vm> --tunnel-through-iap -- -L 12345:localhost:12345`).
4. In Grafana: **Dashboards > New > Import**, once for each file in [`observability/grafana/dashboards/`](../observability/grafana/dashboards/), and pick your Prometheus (`…-prom`), Loki (`…-logs`) and Tempo (`…-traces`) data sources. Start with `zenvyro-home.json`. The dashboards are generated: change [`build_dashboards.py`](../observability/grafana/build_dashboards.py) and run `python3 observability/grafana/build_dashboards.py`, then import again (same uid, so it replaces).
   - To jump from a log line to its trace, open **Connections > Data sources > the Loki data source > Derived fields** and add one: name `TraceID`, type **Label** (structured metadata) `trace_id`, internal link to the Tempo data source, query `${__value.raw}`.
5. Alerts: **Alerting > Alert rules > Import to Grafana-managed rules** with [`observability/grafana/alert-rules.yaml`](../observability/grafana/alert-rules.yaml). Then add a **contact point** for Slack (the same channel as CI failures works) and email, and a **notification policy** routing `severity=critical` to both and `severity=warning` to Slack.

## Dashboards

All tagged `zenvyro` and linked from the bar at the top of each one, with deploy markers on every chart.

| Dashboard | What it shows |
|---|---|
| Zenvyro: Overview | People online, chats, website sessions, availability and error budget, latency, Autopilot answer rate, tokens |
| Zenvyro: API | Traffic, status codes, error ratios, p50/p95/p99 and a latency heatmap by route, slow and failed traces, Node.js runtime, logs. Filters: route, method, log level |
| Zenvyro: Jobs and AI | Autopilot outcomes and escalation reasons, AI calls, latency, tokens by model, slow provider calls, job queues. Filters: queue, purpose, model |
| Zenvyro: Visitors | Chat widget visitors (online, chats, countries, messages by sender) and website visitors (sessions, pages, countries, browsers, devices, Core Web Vitals, JavaScript errors) |
| Zenvyro: Infrastructure | VM CPU, memory, disk, network, load; Postgres connections, transactions, cache hits, size, locks, deadlocks; logs of any container with a search box |
| Zenvyro: SLOs and error budget | API availability (99.5%), API latency (95% under 1 s) and Autopilot reliability (99%): value over 30 days, budget left, burn rates |

## Alerts

| Alert | Fires when |
|---|---|
| ZenvyroApiDown | no API telemetry for 5 minutes |
| ZenvyroApiErrorRateHigh | over 2% of requests return 5xx for 5 minutes |
| ZenvyroApiSlow | API p95 above 1.5 s for 10 minutes |
| ZenvyroEventLoopBlocked | event loop p99 delay above 200 ms for 5 minutes |
| ZenvyroJobQueueStuck | a ready job waits over 2 minutes (customers waiting for AI replies) |
| ZenvyroJobsFailing | more than 3 jobs fail for good in 15 minutes |
| ZenvyroAiFailureRateHigh | over 20% of AI calls fail for 10 minutes |
| ZenvyroAiReplySlow | AI reply p95 above 10 s for 15 minutes |
| ZenvyroAiTokenSpike | tokens this hour over 3x the same hour yesterday (and over 200k) |
| ZenvyroDiskAlmostFull | VM disk over 85% |
| ZenvyroMemoryHigh | VM memory over 90% |
| ZenvyroPostgresDown | Alloy cannot reach Postgres |
| ZenvyroAvailabilityBudgetFastBurn | 5xx ratio over 14.4 times the budget rate in both the last hour and 5 minutes |
| ZenvyroAvailabilityBudgetSlowBurn | 5xx ratio over 6 times the budget rate in both the last 6 hours and 30 minutes |
| ZenvyroLatencyBudgetFastBurn | requests over 1 s at over 14.4 times the latency budget rate (1 hour and 5 minutes) |

Thresholds are starting points; tune them once there is real traffic, and align the AI ones with the targets in open question Q10.

## Not covered yet

- Graceful shutdown: the last seconds of telemetry before a container stops can be lost until the API handles SIGTERM.
- The MCP service is not instrumented (out of scope).
