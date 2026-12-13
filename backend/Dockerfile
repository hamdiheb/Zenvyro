FROM node:22-alpine

WORKDIR /application

# Install from the lockfile only, so every build gets exactly the tested dependency versions.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Only what runs in production: no tests, no local node_modules, no env files (see .dockerignore).
COPY src ./src
COPY db ./db

# The official image ships an unprivileged `node` user; nothing in the app writes to disk.
USER node

EXPOSE 4000
# Liveness only: a database outage must not make Docker restart the API in a loop.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-4000}/health/live" > /dev/null || exit 1

# telemetry.js starts OpenTelemetry only when OTEL_EXPORTER_OTLP_ENDPOINT is set (docker-compose.prod.yml).
CMD ["node", "--import", "./src/observability/telemetry.js", "src/server.js"]
