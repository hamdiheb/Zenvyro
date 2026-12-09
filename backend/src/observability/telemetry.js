// OpenTelemetry bootstrap: traces and metrics over OTLP (to Grafana Alloy on the server, which forwards them to
// Grafana Cloud). It must load before the app, so the process starts with
//   node --import ./src/observability/telemetry.js src/server.js
// It does nothing unless OTEL_EXPORTER_OTLP_ENDPOINT is set, so development and tests run without it.
//
// Standard variables it honours: OTEL_EXPORTER_OTLP_ENDPOINT, OTEL_SERVICE_NAME, OTEL_RESOURCE_ATTRIBUTES
// (for example deployment.environment.name=production,service.version=<commit>), OTEL_METRIC_EXPORT_INTERVAL.
import { register } from 'node:module'

const otlpEndpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim()

if (otlpEndpoint) {
  // ESM modules are patched through a loader hook; it has to be registered before express, pg and http load.
  register('@opentelemetry/instrumentation/hook.mjs', import.meta.url)

  const [
    { NodeSDK },
    { OTLPTraceExporter },
    { OTLPMetricExporter },
    { PeriodicExportingMetricReader },
    { HttpInstrumentation },
    { ExpressInstrumentation },
    { PgInstrumentation },
    { RuntimeNodeInstrumentation },
    { UndiciInstrumentation },
  ] = await Promise.all([
    import('@opentelemetry/sdk-node'),
    import('@opentelemetry/exporter-trace-otlp-proto'),
    import('@opentelemetry/exporter-metrics-otlp-proto'),
    import('@opentelemetry/sdk-metrics'),
    import('@opentelemetry/instrumentation-http'),
    import('@opentelemetry/instrumentation-express'),
    import('@opentelemetry/instrumentation-pg'),
    import('@opentelemetry/instrumentation-runtime-node'),
    import('@opentelemetry/instrumentation-undici'),
  ])

  const isHealthCheck = (request) => request.url?.startsWith('/health')

  const sdk = new NodeSDK({
    serviceName: process.env.OTEL_SERVICE_NAME || 'zenvyro-api',
    // Exporters read OTEL_EXPORTER_OTLP_ENDPOINT and add /v1/traces and /v1/metrics themselves.
    traceExporter: new OTLPTraceExporter(),
    metricReader: new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter(),
      exportIntervalMillis: Number(process.env.OTEL_METRIC_EXPORT_INTERVAL ?? 30000),
    }),
    instrumentations: [
      new HttpInstrumentation({
        // Health checks run every few seconds and would drown the real traffic.
        ignoreIncomingRequestHook: isHealthCheck,
        // Record the path only: query strings can carry cursors and keys.
        requestHook: (span, request) => {
          if (typeof request.url === 'string') span.setAttribute('http.target', request.url.split('?')[0])
        },
      }),
      new ExpressInstrumentation(),
      // Statement text has no values (all queries are parameterised); values themselves are never recorded.
      new PgInstrumentation({ enhancedDatabaseReporting: false }),
      new RuntimeNodeInstrumentation(),
      // fetch(): OpenRouter, geo-IP and REST Countries calls.
      new UndiciInstrumentation(),
    ],
  })

  sdk.start()
  console.log(`OpenTelemetry exporting to ${otlpEndpoint}`)
}
