#!/usr/bin/env python3
"""Builds the Zenvyro Grafana dashboards into observability/grafana/dashboards/*.json.

Run it after changing a panel:  python3 observability/grafana/build_dashboards.py
Every dashboard shares the data source pickers, the links bar (tag "zenvyro") and the deploy markers.
Import the JSON files in Grafana (Dashboards > New > Import); see docs/observability.md.
"""
import json
from pathlib import Path

OUTPUT_DIRECTORY = Path(__file__).parent / "dashboards"

METRICS = {"type": "prometheus", "uid": "${metrics}"}
LOGS = {"type": "loki", "uid": "${logs}"}
TRACES = {"type": "tempo", "uid": "${traces}"}

API = 'job=~".*zenvyro-api"'
API_FILTERED = API + ', http_route=~"$route", http_request_method=~"$method"'
WEB = '{service_name="zenvyro-web"} | logfmt'
SESSION_STARTS = WEB + ' | kind="event" | event_name="session_start"'
PAGE_VIEWS = WEB + ' | kind="event" | event_name="page_view"'
WEB_VITALS = WEB + ' | kind="measurement" | type="web-vitals"'
WEB_ERRORS = WEB + ' | kind="exception"'

AVAILABILITY_OBJECTIVE = 0.995
LATENCY_OBJECTIVE = 0.95
LATENCY_THRESHOLD = "1"
AUTOPILOT_OBJECTIVE = 0.99
PLATFORM_FAILURE_CODES = "ai_failed|ai_unavailable|too_slow|not_configured|review_unavailable|unanswered"

BRAND_TEAL = "#15d4be"
BRAND_BLUE = "#00b5e2"


# ---------------------------------------------------------------- query builders


def prom(expr, legend="", instant=False, ref="A"):
    target = {"datasource": METRICS, "expr": expr, "legendFormat": legend, "refId": ref}
    if instant:
        target.update({"instant": True, "range": False})
    return target


def loki(expr, legend="", instant=False, ref="A"):
    target = {"datasource": LOGS, "expr": expr, "legendFormat": legend, "refId": ref,
              "queryType": "instant" if instant else "range"}
    return target


def traceql(query, limit=20, ref="A"):
    return {"datasource": TRACES, "queryType": "traceql", "query": query, "limit": limit,
            "tableType": "traces", "refId": ref}


def http_errors(window):
    return f'sum(rate(http_server_request_duration_seconds_count{{{API},http_response_status_code=~"5.."}}[{window}]))'


def http_total(window):
    return f'sum(rate(http_server_request_duration_seconds_count{{{API}}}[{window}]))'


def http_fast(window):
    return (f'sum(rate(http_server_request_duration_seconds_bucket{{{API},le=~"{LATENCY_THRESHOLD}|{LATENCY_THRESHOLD}.0"}}'
            f'[{window}]))')


def error_ratio(window):
    return f"({http_errors(window)} or vector(0)) / {http_total(window)}"


def slow_ratio(window):
    return f"1 - {http_fast(window)} / {http_total(window)}"


def autopilot_platform_failures(window):
    return (f'sum(increase(zenvyro_autopilot_outcomes_total{{outcome="escalated",code=~"{PLATFORM_FAILURE_CODES}"}}'
            f'[{window}])) or vector(0)')


def autopilot_total(window):
    return f"sum(increase(zenvyro_autopilot_outcomes_total[{window}]))"


def web_vital_p75(name, window="$__interval"):
    return (f'quantile_over_time(0.75, {WEB_VITALS} | {name}!="" | unwrap {name} | __error__="" [{window}])'
            " by ()")


# ---------------------------------------------------------------- panel builders


class Layout:
    """Places panels left to right in a 24-column grid, wrapping to a new line when full."""

    def __init__(self):
        self.panels = []
        self.x = 0
        self.y = 0
        self.line_height = 0
        self.next_id = 1

    def add(self, panel, width, height):
        if self.x + width > 24:
            self.newline()
        panel["id"] = self.next_id
        self.next_id += 1
        panel["gridPos"] = {"x": self.x, "y": self.y, "w": width, "h": height}
        self.panels.append(panel)
        self.x += width
        self.line_height = max(self.line_height, height)
        return panel

    def newline(self):
        if self.x:
            self.y += self.line_height
        self.x = 0
        self.line_height = 0

    def row(self, title):
        self.newline()
        self.add({"type": "row", "title": title, "collapsed": False, "panels": []}, 24, 1)
        self.newline()


def thresholds(*steps):
    """steps: (value, colour) pairs after the base colour, e.g. thresholds("green", (0.01, "orange"))."""
    base, *rest = steps
    return {"mode": "absolute",
            "steps": [{"color": base, "value": None}] + [{"color": colour, "value": value} for value, colour in rest]}


def timeseries(title, targets, unit="short", description="", stack=False, links=None, minimum=None, maximum=None):
    defaults = {"unit": unit, "custom": {"fillOpacity": 15 if stack else 8, "lineWidth": 2, "showPoints": "never",
                                         "stacking": {"mode": "normal" if stack else "none"}}}
    if minimum is not None:
        defaults["min"] = minimum
    if maximum is not None:
        defaults["max"] = maximum
    if links:
        defaults["links"] = links
    return {"type": "timeseries", "title": title, "description": description, "targets": targets,
            "fieldConfig": {"defaults": defaults, "overrides": []},
            "options": {"legend": {"displayMode": "list", "placement": "bottom"},
                        "tooltip": {"mode": "multi", "sort": "desc"}}}


def stat(title, targets, unit="short", description="", colours=None, decimals=None, graph=False, links=None):
    defaults = {"unit": unit, "thresholds": colours or thresholds(BRAND_BLUE), "color": {"mode": "thresholds"}}
    if decimals is not None:
        defaults["decimals"] = decimals
    if links:
        defaults["links"] = links
    return {"type": "stat", "title": title, "description": description, "targets": targets,
            "fieldConfig": {"defaults": defaults, "overrides": []},
            "options": {"reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False},
                        "colorMode": "value", "graphMode": "area" if graph else "none", "textMode": "value_and_name"
                        if len(targets) > 1 else "value", "justifyMode": "center"}}


def gauge(title, targets, unit="percentunit", description="", colours=None, minimum=0, maximum=1):
    return {"type": "gauge", "title": title, "description": description, "targets": targets,
            "fieldConfig": {"defaults": {"unit": unit, "min": minimum, "max": maximum,
                                         "thresholds": colours or thresholds("red", (0.25, "orange"), (0.5, "green"))},
                            "overrides": []},
            "options": {"reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False},
                        "showThresholdMarkers": True}}


def bars(title, targets, unit="short", description=""):
    """Top-N lists: one horizontal bar per series (instant queries)."""
    return {"type": "bargauge", "title": title, "description": description, "targets": targets,
            "fieldConfig": {"defaults": {"unit": unit, "min": 0, "color": {"mode": "fixed", "fixedColor": BRAND_BLUE},
                                         "thresholds": thresholds(BRAND_BLUE)}, "overrides": []},
            "options": {"orientation": "horizontal", "displayMode": "basic", "showUnfilled": True,
                        "valueMode": "text", "namePlacement": "left",
                        "reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False}}}


def pie(title, targets, description=""):
    return {"type": "piechart", "title": title, "description": description, "targets": targets,
            "fieldConfig": {"defaults": {"unit": "short"}, "overrides": []},
            "options": {"pieType": "donut", "legend": {"displayMode": "table", "placement": "right",
                                                       "values": ["value", "percent"]},
                        "reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False}}}


def heatmap(title, expr, description=""):
    return {"type": "heatmap", "title": title, "description": description,
            "targets": [dict(prom(expr, "{{le}}"), format="heatmap")],
            "options": {"calculate": False, "yAxis": {"unit": "s"}, "color": {"scheme": "Blues", "mode": "scheme"},
                        "cellGap": 1},
            "fieldConfig": {"defaults": {}, "overrides": []}}


def trace_table(title, query, description=""):
    return {"type": "table", "title": title, "description": description, "targets": [traceql(query)],
            "fieldConfig": {"defaults": {}, "overrides": []}, "options": {"showHeader": True}}


def logs(title, expr, description=""):
    return {"type": "logs", "title": title, "description": description, "targets": [loki(expr)],
            "options": {"showTime": True, "wrapLogMessage": True, "sortOrder": "Descending",
                        "enableLogDetails": True, "prettifyLogMessage": False, "dedupStrategy": "none"}}


def text(content, title=""):
    return {"type": "text", "title": title, "options": {"mode": "markdown", "content": content}}


# ---------------------------------------------------------------- dashboard builder


def datasource_variable(name, label, kind):
    return {"name": name, "label": label, "type": "datasource", "query": kind, "current": {}, "hide": 0,
            "refresh": 1}


def query_variable(name, label, query, all_value=".*"):
    return {"name": name, "label": label, "type": "query", "datasource": METRICS,
            "definition": query, "query": {"query": query, "refId": "PrometheusVariableQueryEditor-VariableQuery"},
            "refresh": 2, "multi": True, "includeAll": True, "allValue": all_value, "sort": 1,
            "current": {"selected": True, "text": ["All"], "value": ["$__all"]}}


def loki_label_variable(name, label, label_name, selector):
    return {"name": name, "label": label, "type": "query", "datasource": LOGS,
            "query": {"type": 1, "label": label_name, "stream": selector, "refId": "LokiVariableQueryEditor-VariableQuery"},
            "definition": f"label_values({selector}, {label_name})",
            "refresh": 2, "multi": True, "includeAll": True, "allValue": ".+", "sort": 1,
            "current": {"selected": True, "text": ["All"], "value": ["$__all"]}}


DEPLOY_ANNOTATION = {
    "name": "Deploys",
    "datasource": LOGS,
    "enable": True,
    "iconColor": BRAND_TEAL,
    "expr": '{service_name="application"} |= "API started" | json',
    "titleFormat": "API started",
    "textFormat": "version {{version}}",
    "instant": False,
}

BUILT_IN_ANNOTATION = {
    "builtIn": 1, "datasource": {"type": "grafana", "uid": "-- Grafana --"}, "enable": True, "hide": True,
    "iconColor": "rgba(0, 211, 255, 1)", "name": "Annotations & Alerts", "type": "dashboard",
}


def dashboard(uid, title, description, layout, extra_variables=(), time_from="now-6h"):
    return {
        "uid": uid,
        "title": title,
        "description": description,
        "tags": ["zenvyro"],
        "timezone": "browser",
        "schemaVersion": 39,
        "editable": True,
        "graphTooltip": 1,
        "time": {"from": time_from, "to": "now"},
        "refresh": "1m",
        "links": [{"type": "dashboards", "tags": ["zenvyro"], "asDropdown": False, "includeVars": False,
                   "keepTime": True, "title": "Zenvyro dashboards"}],
        "annotations": {"list": [BUILT_IN_ANNOTATION, DEPLOY_ANNOTATION]},
        "templating": {"list": [
            datasource_variable("metrics", "Metrics", "prometheus"),
            datasource_variable("logs", "Logs", "loki"),
            datasource_variable("traces", "Traces", "tempo"),
            *extra_variables,
        ]},
        "panels": layout.panels,
    }


def trace_link(title="Open matching traces"):
    query = '{resource.service.name="zenvyro-api" && kind=server && span.http.route="${__field.labels.http_route}"}'
    return [{"title": title, "url": "/explore?left=" + json.dumps(
        {"datasource": "${traces}", "queries": [{"refId": "A", "queryType": "traceql", "query": query}],
         "range": {"from": "${__from}", "to": "${__to}"}}, separators=(",", ":"))}]


# ---------------------------------------------------------------- the dashboards


def build_home():
    layout = Layout()
    layout.add(text("**Zenvyro at a glance.** The bar above links to the detail dashboards: API, Jobs and AI, "
                    "Visitors, Infrastructure, SLOs. Teal markers on the charts are API starts (deploys and restarts)."),
               24, 2)
    layout.row("People")
    layout.add(stat("Chat visitors online", [prom(f"sum(zenvyro_realtime_connections{{{API},kind=\"visitor\"}}) or vector(0)", instant=True)],
                    colours=thresholds(BRAND_TEAL), graph=True), 4, 4)
    layout.add(stat("Staff online", [prom(f"sum(zenvyro_realtime_connections{{{API},kind=\"staff\"}}) or vector(0)", instant=True)],
                    colours=thresholds(BRAND_TEAL)), 4, 4)
    layout.add(stat("Chats started (24 h)", [prom("sum(increase(zenvyro_chat_conversations_started_total[24h])) or vector(0)", instant=True)],
                    decimals=0), 4, 4)
    layout.add(stat("Messages (24 h)", [prom("sum(increase(zenvyro_chat_messages_total[24h])) or vector(0)", instant=True)],
                    decimals=0), 4, 4)
    layout.add(stat("Website sessions (24 h)", [loki(f"sum(count_over_time({SESSION_STARTS} [24h]))", instant=True)],
                    decimals=0), 4, 4)
    layout.add(stat("Page views (24 h)", [loki(f"sum(count_over_time({PAGE_VIEWS} [24h]))", instant=True)],
                    decimals=0), 4, 4)

    layout.row("Health")
    layout.add(stat("Availability, 30 days", [prom(f"1 - ({error_ratio('30d')})", instant=True)], unit="percentunit",
                    decimals=2, description=f"Share of API requests without a 5xx. Objective {AVAILABILITY_OBJECTIVE:.1%}.",
                    colours=thresholds("red", (AVAILABILITY_OBJECTIVE, "green"))), 4, 4)
    layout.add(stat("Error budget left", [prom(f"1 - ({error_ratio('30d')}) / {1 - AVAILABILITY_OBJECTIVE}", instant=True)],
                    unit="percentunit", decimals=0, colours=thresholds("red", (0.25, "orange"), (0.5, "green"))), 4, 4)
    layout.add(stat("Requests per second", [prom(http_total("5m"), instant=True)], unit="reqps", decimals=2, graph=True), 4, 4)
    layout.add(stat("5xx in the last hour", [prom(error_ratio("1h"), instant=True)], unit="percentunit", decimals=2,
                    colours=thresholds("green", (0.01, "orange"), (0.02, "red"))), 4, 4)
    layout.add(stat("p95 latency (1 h)", [prom(f"histogram_quantile(0.95, sum by (le) (rate(http_server_request_duration_seconds_bucket{{{API}}}[1h])))", instant=True)],
                    unit="s", colours=thresholds("green", (1, "orange"), (1.5, "red"))), 4, 4)
    layout.add(stat("Oldest waiting job", [prom("max(zenvyro_jobs_oldest_ready_age_seconds) or vector(0)", instant=True)],
                    unit="s", description="Customers wait for AI replies while jobs wait.",
                    colours=thresholds("green", (30, "orange"), (120, "red"))), 4, 4)

    layout.row("AI")
    layout.add(stat("Answered by Autopilot (24 h)", [prom(
        'sum(increase(zenvyro_autopilot_outcomes_total{outcome="answered"}[24h])) / sum(increase(zenvyro_autopilot_outcomes_total[24h]))',
        instant=True)], unit="percentunit", decimals=0, description="Autopilot decisions that sent a reply instead of handing over to a person."), 6, 4)
    layout.add(stat("AI calls failed (1 h)", [prom(
        'sum(rate(zenvyro_ai_calls_total{status="failed"}[1h])) / sum(rate(zenvyro_ai_calls_total[1h]))', instant=True)],
        unit="percentunit", decimals=1, colours=thresholds("green", (0.05, "orange"), (0.2, "red"))), 6, 4)
    layout.add(stat("Tokens (24 h)", [prom("sum(increase(zenvyro_ai_tokens_total[24h])) or vector(0)", instant=True)],
                    unit="short", decimals=0), 6, 4)
    layout.add(stat("p95 AI call (1 h)", [prom("histogram_quantile(0.95, sum by (le) (rate(zenvyro_ai_call_duration_seconds_bucket[1h])))", instant=True)],
                    unit="s", colours=thresholds("green", (5, "orange"), (10, "red"))), 6, 4)

    layout.row("Trends")
    layout.add(timeseries("Visitors", [
        prom(f'sum(zenvyro_realtime_connections{{{API},kind="visitor"}})', "chat visitors online"),
        loki(f"sum(count_over_time({SESSION_STARTS} [$__interval]))", "website sessions started", ref="B"),
    ]), 12, 8)
    layout.add(timeseries("Requests and errors", [
        prom(f"sum(rate(http_server_request_duration_seconds_count{{{API}}}[$__rate_interval]))", "requests/s"),
        prom(f'sum(rate(http_server_request_duration_seconds_count{{{API},http_response_status_code=~"5.."}}[$__rate_interval]))',
             "5xx/s", ref="B"),
    ], unit="reqps"), 12, 8)
    return dashboard("zenvyro-home", "Zenvyro: Overview", "The home page: people, health and AI at a glance.", layout)


def build_api():
    layout = Layout()
    layout.row("Traffic")
    layout.add(timeseries("Requests per second by route", [prom(
        f"sum by (http_route) (rate(http_server_request_duration_seconds_count{{{API_FILTERED}}}[$__rate_interval]))",
        "{{http_route}}")], unit="reqps", stack=True, links=trace_link()), 12, 8)
    layout.add(timeseries("Responses by status code", [prom(
        f"sum by (http_response_status_code) (rate(http_server_request_duration_seconds_count{{{API_FILTERED}}}[$__rate_interval]))",
        "{{http_response_status_code}}")], unit="reqps", stack=True), 12, 8)
    layout.add(timeseries("5xx ratio by route", [prom(
        f'sum by (http_route) (rate(http_server_request_duration_seconds_count{{{API_FILTERED},http_response_status_code=~"5.."}}[$__rate_interval]))'
        f" / sum by (http_route) (rate(http_server_request_duration_seconds_count{{{API_FILTERED}}}[$__rate_interval]))",
        "{{http_route}}")], unit="percentunit", links=trace_link()), 12, 8)
    layout.add(timeseries("4xx ratio by route", [prom(
        f'sum by (http_route) (rate(http_server_request_duration_seconds_count{{{API_FILTERED},http_response_status_code=~"4.."}}[$__rate_interval]))'
        f" / sum by (http_route) (rate(http_server_request_duration_seconds_count{{{API_FILTERED}}}[$__rate_interval]))",
        "{{http_route}}")], unit="percentunit",
        description="Many 401 or 429 at once can mean someone is probing the API."), 12, 8)

    layout.row("Latency")
    for quantile, label in ((0.5, "p50"), (0.95, "p95"), (0.99, "p99")):
        layout.add(timeseries(f"{label} latency by route", [prom(
            f"histogram_quantile({quantile}, sum by (le, http_route) (rate(http_server_request_duration_seconds_bucket{{{API_FILTERED}}}[$__rate_interval])))",
            "{{http_route}}")], unit="s", links=trace_link()), 8, 8)
    layout.add(heatmap("Latency distribution", f"sum by (le) (increase(http_server_request_duration_seconds_bucket{{{API_FILTERED}}}[$__rate_interval]))"), 12, 8)
    layout.add(bars("Slowest routes (p95 over the range)", [prom(
        f"topk(10, histogram_quantile(0.95, sum by (le, http_route) (rate(http_server_request_duration_seconds_bucket{{{API_FILTERED}}}[$__range]))))",
        "{{http_route}}", instant=True)], unit="s"), 12, 8)

    layout.row("Traces: click a trace id to open it")
    layout.add(trace_table("Slow requests (over 1 s)",
                           '{resource.service.name="zenvyro-api" && kind=server && duration > 1s}'), 12, 9)
    layout.add(trace_table("Failed requests", '{resource.service.name="zenvyro-api" && kind=server && status=error}'), 12, 9)

    layout.row("Node.js runtime")
    layout.add(timeseries("Event loop delay", [
        prom(f"max(nodejs_eventloop_delay_p50_seconds{{{API}}})", "p50"),
        prom(f"max(nodejs_eventloop_delay_p99_seconds{{{API}}})", "p99", ref="B"),
    ], unit="s"), 8, 7)
    layout.add(timeseries("Event loop utilisation", [prom(f"max(nodejs_eventloop_utilization_ratio{{{API}}})", "utilisation")],
                          unit="percentunit", minimum=0, maximum=1), 8, 7)
    layout.add(timeseries("Heap", [
        prom(f"sum(v8js_memory_heap_used_bytes{{{API}}})", "used"),
        prom(f"sum(v8js_memory_heap_limit_bytes{{{API}}})", "limit", ref="B"),
    ], unit="bytes"), 8, 7)
    layout.add(timeseries("Garbage collection time", [prom(
        f"sum by (v8js_gc_type) (rate(v8js_gc_duration_seconds_sum{{{API}}}[$__rate_interval]))", "{{v8js_gc_type}}")],
        unit="percentunit", stack=True), 12, 7)
    layout.add(timeseries("Open Socket.IO connections", [prom(
        f"sum by (kind) (zenvyro_realtime_connections{{{API}}})", "{{kind}}")]), 12, 7)

    layout.row("Logs")
    layout.add(logs("API logs", '{service_name="application"} | json | level=~"$level"'), 24, 10)
    variables = [
        query_variable("route", "Route", f"label_values(http_server_request_duration_seconds_count{{{API}}}, http_route)"),
        query_variable("method", "Method", f"label_values(http_server_request_duration_seconds_count{{{API}}}, http_request_method)"),
        {"name": "level", "label": "Log level", "type": "custom", "query": "error,warn,info", "multi": True,
         "includeAll": True, "allValue": ".+",
         "current": {"selected": True, "text": ["error", "warn"], "value": ["error", "warn"]}},
    ]
    return dashboard("zenvyro-api", "Zenvyro: API", "Traffic, errors, latency, traces and logs of the API.", layout, variables)


def build_jobs_ai():
    layout = Layout()
    queue = 'queue=~"$queue"'
    ai = 'purpose=~"$purpose", model=~"$model"'
    layout.row("Autopilot")
    layout.add(pie("Autopilot outcomes", [prom(
        "sum by (outcome) (increase(zenvyro_autopilot_outcomes_total[$__range]))", "{{outcome}}", instant=True)],
        description="answered: the AI replied. escalated: handed to a person."), 8, 8)
    layout.add(bars("Why the Autopilot handed over", [prom(
        'sort_desc(sum by (code) (increase(zenvyro_autopilot_outcomes_total{outcome="escalated"}[$__range])))',
        "{{code}}", instant=True)],
        description="Rules and the AI's own signals (needs_human, keyword_rule, low_confidence, ...) versus platform "
                    "problems (ai_failed, ai_unavailable, too_slow)."), 8, 8)
    layout.add(timeseries("Autopilot decisions per hour", [prom(
        "sum by (outcome) (increase(zenvyro_autopilot_outcomes_total[1h]))", "{{outcome}}")], stack=True), 8, 8)

    layout.row("AI calls")
    layout.add(timeseries("AI calls by purpose and status", [prom(
        f"sum by (purpose, status) (rate(zenvyro_ai_calls_total{{{ai}}}[$__rate_interval]))", "{{purpose}} {{status}}")],
        unit="reqps", stack=True), 12, 8)
    layout.add(timeseries("AI call latency by purpose", [
        prom(f"histogram_quantile(0.5, sum by (le, purpose) (rate(zenvyro_ai_call_duration_seconds_bucket{{{ai}}}[$__rate_interval])))", "p50 {{purpose}}"),
        prom(f"histogram_quantile(0.95, sum by (le, purpose) (rate(zenvyro_ai_call_duration_seconds_bucket{{{ai}}}[$__rate_interval])))", "p95 {{purpose}}", ref="B"),
    ], unit="s"), 12, 8)
    layout.add(timeseries("Tokens per hour by model", [prom(
        f"sum by (model, direction) (increase(zenvyro_ai_tokens_total{{{ai}}}[1h]))", "{{model}} {{direction}}")],
        stack=True, description="Per-business cost comes from the ai_runs table, not from metrics."), 12, 8)
    layout.add(bars("Tokens by model over the range", [prom(
        f"sort_desc(sum by (model) (increase(zenvyro_ai_tokens_total{{{ai}}}[$__range])))", "{{model}}", instant=True)]), 12, 8)
    layout.add(timeseries("AI errors by code", [prom(
        f'sum by (error_code) (rate(zenvyro_ai_calls_total{{{ai},status="failed"}}[$__rate_interval]))', "{{error_code}}")],
        unit="reqps", stack=True), 12, 8)
    layout.add(trace_table("Slow calls to the AI provider (over 5 s)",
                           '{resource.service.name="zenvyro-api" && kind=client && span.server.address=~".*openrouter.*" && duration > 5s}'),
               12, 8)

    layout.row("Background jobs")
    layout.add(timeseries("Queued jobs", [prom(f"sum by (queue) (zenvyro_jobs_queued{{{queue}}})", "{{queue}}")]), 8, 7)
    layout.add(timeseries("Oldest ready job age", [prom(f"max by (queue) (zenvyro_jobs_oldest_ready_age_seconds{{{queue}}})", "{{queue}}")],
                          unit="s"), 8, 7)
    layout.add(timeseries("Running jobs", [prom(f"sum by (queue) (zenvyro_jobs_running{{{queue}}})", "{{queue}}")]), 8, 7)
    layout.add(timeseries("Job attempts by outcome", [prom(
        f"sum by (queue, outcome) (rate(zenvyro_jobs_attempts_total{{{queue}}}[$__rate_interval]))", "{{queue}} {{outcome}}")],
        unit="reqps", stack=True), 12, 7)
    layout.add(timeseries("p95 job attempt duration", [prom(
        f"histogram_quantile(0.95, sum by (le, queue) (rate(zenvyro_jobs_attempt_duration_seconds_bucket{{{queue}}}[$__rate_interval])))",
        "{{queue}}")], unit="s"), 12, 7)
    variables = [
        query_variable("queue", "Queue", "label_values(zenvyro_jobs_attempts_total, queue)"),
        query_variable("purpose", "AI purpose", "label_values(zenvyro_ai_calls_total, purpose)"),
        query_variable("model", "AI model", "label_values(zenvyro_ai_calls_total, model)"),
    ]
    return dashboard("zenvyro-jobs-ai", "Zenvyro: Jobs and AI", "Autopilot outcomes, AI calls and tokens, background jobs.",
                     layout, variables)


def build_visitors():
    layout = Layout()
    layout.add(text("**Chat widget visitors** are the people chatting on your clients' websites, counted on the server "
                    "(no ids or personal data). **Website visitors** are people on zenvyro.site and the staff app, "
                    "measured in the browser with Grafana Faro: sessions, pages, speed and errors. The chat widget "
                    "itself is not tracked in the browser."), 24, 3)
    layout.row("Chat widget visitors")
    layout.add(stat("Online now", [prom(f'sum(zenvyro_realtime_connections{{{API},kind="visitor"}}) or vector(0)', instant=True)],
                    colours=thresholds(BRAND_TEAL), graph=True), 6, 4)
    layout.add(stat("Chats started", [prom("sum(increase(zenvyro_chat_conversations_started_total[$__range])) or vector(0)", instant=True)],
                    decimals=0, description="In the selected time range."), 6, 4)
    layout.add(stat("Visitor messages", [prom('sum(increase(zenvyro_chat_messages_total{sender="customer"}[$__range])) or vector(0)', instant=True)],
                    decimals=0), 6, 4)
    layout.add(stat("Handed to a person", [prom(
        'sum(increase(zenvyro_autopilot_outcomes_total{outcome="escalated"}[$__range])) / sum(increase(zenvyro_autopilot_outcomes_total[$__range]))',
        instant=True)], unit="percentunit", decimals=0, description="Share of Autopilot decisions that escalated."), 6, 4)
    layout.add(timeseries("Chat visitors online", [prom(f'sum(zenvyro_realtime_connections{{{API},kind="visitor"}})', "online")]), 12, 8)
    layout.add(timeseries("Chats started per hour", [prom(
        "sum(increase(zenvyro_chat_conversations_started_total[1h]))", "chats")]), 12, 8)
    layout.add(bars("Chats by country", [prom(
        "topk(15, sum by (country) (increase(zenvyro_chat_conversations_started_total[$__range])))", "{{country}}", instant=True)]), 8, 9)
    layout.add(timeseries("Messages per hour by sender", [prom(
        "sum by (sender) (increase(zenvyro_chat_messages_total[1h]))", "{{sender}}")], stack=True,
        description="customer: visitors. ai: Autopilot replies and holding messages. agent: staff."), 16, 9)

    layout.row("Website visitors (zenvyro.site and the staff app)")
    layout.add(stat("Sessions", [loki(f"sum(count_over_time({SESSION_STARTS} [$__range]))", instant=True)], decimals=0), 6, 4)
    layout.add(stat("Page views", [loki(f"sum(count_over_time({PAGE_VIEWS} [$__range]))", instant=True)], decimals=0), 6, 4)
    layout.add(stat("Pages per session", [loki(
        f"sum(count_over_time({PAGE_VIEWS} [$__range])) / sum(count_over_time({SESSION_STARTS} [$__range]))", instant=True)],
        decimals=1), 6, 4)
    layout.add(stat("JavaScript errors", [loki(f"sum(count_over_time({WEB_ERRORS} [$__range]))", instant=True)],
                    decimals=0, colours=thresholds("green", (1, "orange"), (20, "red"))), 6, 4)
    layout.add(timeseries("Sessions and page views", [
        loki(f"sum(count_over_time({SESSION_STARTS} [$__interval]))", "sessions"),
        loki(f"sum(count_over_time({PAGE_VIEWS} [$__interval]))", "page views", ref="B"),
    ]), 16, 8)
    layout.add(bars("Top pages", [loki(
        f"topk(15, sum by (event_data_path) (count_over_time({PAGE_VIEWS} [$__range])))", "{{event_data_path}}", instant=True)]),
        8, 8)
    layout.add(bars("Countries", [loki(
        f"topk(15, sum by (session_attr_country) (count_over_time({SESSION_STARTS} [$__range])))", "{{session_attr_country}}",
        instant=True)], description="From the visitor's IP at the edge (Vercel); the IP itself is never stored."), 8, 9)
    layout.add(pie("Browsers", [loki(
        f"sum by (browser_name) (count_over_time({SESSION_STARTS} [$__range]))", "{{browser_name}}", instant=True)]), 8, 9)
    layout.add(pie("Devices", [loki(
        f"sum by (browser_mobile) (count_over_time({SESSION_STARTS} [$__range]))", "mobile: {{browser_mobile}}", instant=True)]), 8, 9)

    layout.row("Website speed (Core Web Vitals, 75th percentile)")
    vitals = (
        ("lcp", "Largest contentful paint", "ms", (2500, 4000)),
        ("inp", "Interaction to next paint", "ms", (200, 500)),
        ("cls", "Cumulative layout shift", "none", (0.1, 0.25)),
        ("fcp", "First contentful paint", "ms", (1800, 3000)),
        ("ttfb", "Time to first byte", "ms", (800, 1800)),
    )
    for name, title, unit, (good, poor) in vitals:
        layout.add(stat(title, [loki(web_vital_p75(name, "$__range"), instant=True)], unit=unit, decimals=2 if unit == "none" else 0,
                        colours=thresholds("green", (good, "orange"), (poor, "red")),
                        description=f"Good under {good}, poor over {poor} (Google's thresholds)."), 5 if name != "ttfb" else 4, 4)
    layout.add(timeseries("Web vitals over time (ms)", [
        loki(web_vital_p75(name), name.upper(), ref=chr(65 + index)) for index, name in enumerate(("lcp", "inp", "fcp", "ttfb"))
    ], unit="ms"), 24, 8)

    layout.row("Website errors")
    layout.add(bars("Most frequent JavaScript errors", [loki(
        f"topk(10, sum by (value) (count_over_time({WEB_ERRORS} [$__range])))", "{{value}}", instant=True)]), 12, 9)
    layout.add(logs("Latest JavaScript errors", WEB_ERRORS), 12, 9)
    return dashboard("zenvyro-visitors", "Zenvyro: Visitors", "Chat widget visitors and website visitors.", layout,
                     time_from="now-24h")


def build_infrastructure():
    layout = Layout()
    layout.row("Server")
    layout.add(stat("CPU", [prom('1 - avg(rate(node_cpu_seconds_total{mode="idle"}[5m]))', instant=True)], unit="percentunit",
                    colours=thresholds("green", (0.7, "orange"), (0.9, "red"))), 6, 4)
    layout.add(stat("Memory", [prom("1 - sum(node_memory_MemAvailable_bytes) / sum(node_memory_MemTotal_bytes)", instant=True)],
                    unit="percentunit", colours=thresholds("green", (0.8, "orange"), (0.9, "red"))), 6, 4)
    layout.add(stat("Disk (/)", [prom('1 - sum(node_filesystem_avail_bytes{mountpoint="/"}) / sum(node_filesystem_size_bytes{mountpoint="/"})', instant=True)],
                    unit="percentunit", colours=thresholds("green", (0.75, "orange"), (0.85, "red"))), 6, 4)
    layout.add(stat("Uptime", [prom("time() - max(node_boot_time_seconds)", instant=True)], unit="s"), 6, 4)
    layout.add(timeseries("CPU by mode", [prom(
        'sum by (mode) (rate(node_cpu_seconds_total{mode!="idle"}[$__rate_interval])) / scalar(count(count by (cpu) (node_cpu_seconds_total)))',
        "{{mode}}")], unit="percentunit", stack=True), 8, 8)
    layout.add(timeseries("Memory", [
        prom("sum(node_memory_MemTotal_bytes) - sum(node_memory_MemAvailable_bytes)", "used"),
        prom("sum(node_memory_MemAvailable_bytes)", "available", ref="B"),
    ], unit="bytes", stack=True), 8, 8)
    layout.add(timeseries("Load average", [
        prom("max(node_load1)", "1 min"), prom("max(node_load5)", "5 min", ref="B"), prom("max(node_load15)", "15 min", ref="C"),
    ]), 8, 8)
    devices = 'device!~"lo|veth.*|docker.*|br-.*"'
    layout.add(timeseries("Network", [
        prom(f"sum(rate(node_network_receive_bytes_total{{{devices}}}[$__rate_interval]))", "in"),
        prom(f"-sum(rate(node_network_transmit_bytes_total{{{devices}}}[$__rate_interval]))", "out", ref="B"),
    ], unit="Bps"), 12, 8)
    layout.add(timeseries("Disk I/O", [
        prom("sum(rate(node_disk_read_bytes_total[$__rate_interval]))", "read"),
        prom("-sum(rate(node_disk_written_bytes_total[$__rate_interval]))", "write", ref="B"),
    ], unit="Bps"), 12, 8)

    layout.row("Postgres")
    database = 'datname!~"template.*|postgres"'
    layout.add(timeseries("Connections by state", [prom("sum by (state) (pg_stat_activity_count)", "{{state}}")], stack=True), 8, 8)
    layout.add(timeseries("Transactions per second", [
        prom(f"sum(rate(pg_stat_database_xact_commit{{{database}}}[$__rate_interval]))", "commits"),
        prom(f"sum(rate(pg_stat_database_xact_rollback{{{database}}}[$__rate_interval]))", "rollbacks", ref="B"),
    ], unit="ops"), 8, 8)
    layout.add(timeseries("Cache hit ratio", [prom(
        f"sum(rate(pg_stat_database_blks_hit{{{database}}}[$__rate_interval])) / (sum(rate(pg_stat_database_blks_hit{{{database}}}[$__rate_interval])) + sum(rate(pg_stat_database_blks_read{{{database}}}[$__rate_interval])))",
        "hit ratio")], unit="percentunit", maximum=1, description="Below 99% usually means the database needs more memory."), 8, 8)
    layout.add(timeseries("Database size", [prom(f"sum by (datname) (pg_database_size_bytes{{{database}}})", "{{datname}}")],
                          unit="bytes"), 8, 8)
    layout.add(timeseries("Locks by mode", [prom("sum by (mode) (pg_locks_count)", "{{mode}}")], stack=True), 8, 8)
    layout.add(timeseries("Deadlocks and conflicts", [
        prom(f"sum(increase(pg_stat_database_deadlocks{{{database}}}[$__rate_interval]))", "deadlocks"),
        prom(f"sum(increase(pg_stat_database_conflicts{{{database}}}[$__rate_interval]))", "conflicts", ref="B"),
    ]), 8, 8)
    layout.add(timeseries("App connection pool", [prom("sum by (job, state) (zenvyro_db_pool_connections)", "{{job}} {{state}}")],
                          stack=True, description="Connections the API (and a separate worker) hold, by state. Capped by DATABASE_POOL_MAX."), 12, 8)
    layout.add(timeseries("Queries waiting for a connection", [prom("sum by (job) (zenvyro_db_pool_waiting)", "{{job}}")],
                          description="Above 0 for long: the pool is too small or queries are slow. A wait longer than DATABASE_CONNECTION_TIMEOUT_MS answers 503."), 12, 8)

    layout.row("Container logs")
    layout.add(logs("Logs", '{service_name=~"$service"} |~ "$search"'), 24, 12)
    variables = [
        loki_label_variable("service", "Service", "service_name", '{service_name=~".+"}'),
        {"name": "search", "label": "Search", "type": "textbox", "query": "", "current": {"text": "", "value": ""}},
    ]
    return dashboard("zenvyro-infrastructure", "Zenvyro: Infrastructure", "The VM, Postgres and container logs.", layout, variables)


def slo_section(layout, title, objective, bad_ratio, description):
    """Four stats and a trend for one SLO. bad_ratio(window) returns the PromQL share of bad events."""
    budget = 1 - objective
    layout.row(f"{title}: objective {objective:.1%} over 30 days")
    layout.add(text(description), 6, 6)
    layout.add(stat("Over 30 days", [prom(f"1 - ({bad_ratio('30d')})", instant=True)], unit="percentunit", decimals=3,
                    colours=thresholds("red", (objective, "green"))), 4, 6)
    layout.add(gauge("Error budget left", [prom(f"1 - ({bad_ratio('30d')}) / {budget}", instant=True)]), 4, 6)
    layout.add(stat("Burn rate", [
        prom(f"({bad_ratio('1h')}) / {budget}", "1 h", instant=True),
        prom(f"({bad_ratio('6h')}) / {budget}", "6 h", instant=True, ref="B"),
    ], decimals=1, colours=thresholds("green", (1, "orange"), (6, "red")),
        description="1 means the budget lasts exactly 30 days. Over 14 in the last hour pages someone."), 4, 6)
    layout.add(timeseries("Budget left over time", [prom(f"1 - ({bad_ratio('30d')}) / {budget}", "budget left")],
                          unit="percentunit", maximum=1), 6, 6)


def build_slo():
    layout = Layout()
    layout.add(text("**Service level objectives.** Each objective allows a small share of bad events over 30 days: the "
                    "*error budget*. The **burn rate** says how fast it is being spent: 1 spends it in exactly 30 days, "
                    "14 spends it in about two days. Alerts fire on fast burns (see alert-rules.yaml)."), 24, 3)
    slo_section(layout, "API availability", AVAILABILITY_OBJECTIVE, error_ratio,
                "**Good event:** an API request that does not end in a 5xx. Health checks are not counted.")
    slo_section(layout, "API latency", LATENCY_OBJECTIVE, slow_ratio,
                f"**Good event:** an API request answered in under {LATENCY_THRESHOLD} s.")
    slo_section(layout, "Autopilot reliability", AUTOPILOT_OBJECTIVE,
                lambda window: f"({autopilot_platform_failures(window)}) / {autopilot_total(window)}",
                "**Good event:** an Autopilot decision not caused by a platform problem (AI failed or unavailable, "
                "too slow, not configured). Escalations by rules or the AI's own judgement are good events.")
    return dashboard("zenvyro-slo", "Zenvyro: SLOs and error budget", "Availability, latency and Autopilot objectives.",
                     layout, time_from="now-7d")


def main():
    OUTPUT_DIRECTORY.mkdir(exist_ok=True)
    builders = (build_home, build_api, build_jobs_ai, build_visitors, build_infrastructure, build_slo)
    for builder in builders:
        board = builder()
        path = OUTPUT_DIRECTORY / f"{board['uid']}.json"
        path.write_text(json.dumps(board, indent=2) + "\n")
        print(f"{path.relative_to(Path.cwd()) if path.is_relative_to(Path.cwd()) else path}: {len(board['panels'])} panels")


if __name__ == "__main__":
    main()
