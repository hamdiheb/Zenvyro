#!/usr/bin/env bash
# Runs ON the Google VM, as root, during a deploy. The GitHub Actions workflow (.github/workflows/deploy.yml)
# pipes this file into `gcloud compute ssh ... --command 'sudo bash -s'`, after a few variable lines:
#   APP_DIR         the git clone of this repo on the VM (where docker-compose.yml and .env live)
#   DEPLOY_SHA      the commit that passed CI on main
#   BACKEND_IMAGE   <region>-docker.pkg.dev/<project>/<repository>/backend:<sha>, already pushed
#   REGISTRY_HOST   <region>-docker.pkg.dev
#   REGISTRY_TOKEN  short-lived Google access token, to pull the image
#   GITHUB_REPOSITORY, GITHUB_FETCH_TOKEN  owner/name and the workflow's read-only token (valid until the job
#                   ends), so the private repo can be fetched without storing credentials on the VM
#
# Order: update the checkout, pull the image, back up the database, migrate, switch the API container,
# wait for /health/ready, roll back the container if it never gets ready.
# Migrations are NOT rolled back: every migration must keep working with the previous app version
# (expand first, contract in a later deploy).
set -euo pipefail

# The script itself arrives on stdin (`bash -s`). Bash reads a whole function before running it, and main runs
# with stdin from /dev/null, so commands that read stdin (docker compose exec/run) cannot eat the script.
main() {
  : "${APP_DIR:?}" "${DEPLOY_SHA:?}" "${BACKEND_IMAGE:?}" "${REGISTRY_HOST:?}" "${REGISTRY_TOKEN:?}"
  : "${GITHUB_REPOSITORY:?}" "${GITHUB_FETCH_TOKEN:?}"

  BACKUPS_TO_KEEP=10
  READY_ATTEMPTS=45
  READY_INTERVAL_SECONDS=2

  log() { printf '\n==> %s\n' "$*"; }

  cd "$APP_DIR"

  # The clone belongs to whoever set up the VM; run git as that user so file ownership does not change.
  REPOSITORY_OWNER=$(stat -c %U "$APP_DIR")
  as_owner() { runuser -u "$REPOSITORY_OWNER" -- "$@"; }

  # Git asks this file for the credentials. It is readable by the owner only and removed on exit, so the
  # token is never written to the git config or shown in the process list.
  ASKPASS_DIRECTORY=$(mktemp -d)
  trap 'rm -rf "$ASKPASS_DIRECTORY"' EXIT
  ASKPASS_FILE="$ASKPASS_DIRECTORY/askpass.sh"
  printf '#!/bin/sh\ncase "$1" in Username*) echo x-access-token ;; *) echo %q ;; esac\n' "$GITHUB_FETCH_TOKEN" > "$ASKPASS_FILE"
  chmod 700 "$ASKPASS_DIRECTORY" "$ASKPASS_FILE"
  chown -R "$REPOSITORY_OWNER" "$ASKPASS_DIRECTORY"

  log "Updating the checkout to $DEPLOY_SHA"
  if ! as_owner git diff --quiet HEAD --; then
    echo "The checkout in $APP_DIR has local changes to tracked files. Commit or discard them, then re-run the deploy." >&2
    as_owner git status --short >&2
    exit 1
  fi
  as_owner env GIT_ASKPASS="$ASKPASS_FILE" GIT_TERMINAL_PROMPT=0 \
    git fetch --quiet "https://github.com/$GITHUB_REPOSITORY.git" "+refs/heads/main:refs/remotes/origin/main"
  as_owner git checkout --quiet main
  # Fast-forward only: if the VM's main has diverged from GitHub, stop instead of overwriting anything.
  as_owner git merge --quiet --ff-only "$DEPLOY_SHA"

  # The API's own database role (#168). Made once, on this server, and never printed.
  if ! grep -Eq '^APP_DATABASE_PASSWORD=.+' .env; then
    log "Creating the password of the API's database role in .env"
    printf '\nAPP_DATABASE_PASSWORD=%s\n' "$(openssl rand -hex 32)" >> .env
  fi

  COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.prod.yml)
  mkdir -p .deploy backups

  # The image running now, for rollback. On the first pipeline deploy it is the image compose built on the VM.
  PREVIOUS_IMAGE=$(cat .deploy/current-image 2>/dev/null || true)
  if [ -z "$PREVIOUS_IMAGE" ]; then
    RUNNING_CONTAINER=$(docker compose ps -q application 2>/dev/null || true)
    if [ -n "$RUNNING_CONTAINER" ]; then
      PREVIOUS_IMAGE=$(docker inspect --format '{{.Image}}' "$RUNNING_CONTAINER")
    fi
  fi
  echo "previous image: ${PREVIOUS_IMAGE:-none}"

  log "Pulling $BACKEND_IMAGE"
  printf '%s' "$REGISTRY_TOKEN" | docker login --username oauth2accesstoken --password-stdin "https://$REGISTRY_HOST" > /dev/null
  export BACKEND_IMAGE
  # Reported as service.version on traces and metrics (docker-compose.prod.yml).
  export DEPLOY_SHA
  docker pull --quiet "$BACKEND_IMAGE"
  docker logout "https://$REGISTRY_HOST" > /dev/null

  log "Making sure the database is up"
  "${COMPOSE[@]}" up -d --wait db

  log "Backing up the database before migrating"
  BACKUP_FILE="backups/pre-deploy-$(date -u +%Y%m%dT%H%M%SZ)-${DEPLOY_SHA:0:7}.dump"
  "${COMPOSE[@]}" exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > "$BACKUP_FILE"
  chmod 600 "$BACKUP_FILE"
  echo "backup: $APP_DIR/$BACKUP_FILE ($(du -h "$BACKUP_FILE" | cut -f1))"
  # Keep the newest backups only, and none older than 30 days (#203: deleted data leaves the backups within
  # 30 days). The backup-pruner service applies the 30 days between deploys too.
  ls -1t backups/pre-deploy-*.dump | tail -n +$((BACKUPS_TO_KEEP + 1)) | xargs -r rm -f
  find backups -name 'pre-deploy-*.dump' -type f -mtime +29 -delete

  log "Running database migrations"
  "${COMPOSE[@]}" run --rm --no-deps migrate

  # Jobs run in the API, or in their own container when .env says so (#179).
  SEPARATE_WORKER=false
  if grep -Eq '^SEPARATE_WORKER=true[[:space:]]*$' .env; then
    SEPARATE_WORKER=true
    export API_RUNS_JOBS=false
  fi

  # Called with the image to run in BACKEND_IMAGE: the new one, or the previous one on a rollback.
  start_backend() {
    if [ "$SEPARATE_WORKER" = true ]; then
      "${COMPOSE[@]}" --profile worker up -d --no-deps application worker
    else
      "${COMPOSE[@]}" up -d --no-deps application
      # Only after the API runs the jobs again, so none are left waiting.
      "${COMPOSE[@]}" --profile worker rm --stop --force worker
    fi
  }

  log "Starting the API on the new image (separate job worker: $SEPARATE_WORKER)"
  start_backend

  wait_until_ready() {
    for attempt in $(seq 1 "$READY_ATTEMPTS"); do
      if "${COMPOSE[@]}" exec -T application wget -qO- "http://127.0.0.1:4000/health/ready" > /dev/null 2>&1; then
        echo "ready after $attempt attempt(s)"
        return 0
      fi
      sleep "$READY_INTERVAL_SECONDS"
    done
    return 1
  }

  if wait_until_ready; then
    printf '%s\n' "$BACKEND_IMAGE" > .deploy/current-image
    printf '%s\n' "$DEPLOY_SHA" > .deploy/current-sha
    log "Database roles the API is connected as"
    "${COMPOSE[@]}" exec -T db sh -c 'psql -X -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT DISTINCT usename || CASE WHEN usesuper THEN \$\$ (superuser)\$\$ ELSE \$\$ (not a superuser)\$\$ END FROM pg_stat_activity JOIN pg_user USING (usename) WHERE application_name = \$\$zenvyro-backend\$\$"' || true
    # Observability is optional: start or update Grafana Alloy only when Grafana Cloud is configured.
    if grep -Eq '^GRAFANA_CLOUD_API_TOKEN=.+' .env 2>/dev/null; then
      # Recreated every time: its config (observability/alloy/config.alloy) is a mounted file, and compose
      # does not notice when only that file changes. Telemetry pauses for a few seconds.
      log "Starting Grafana Alloy"
      "${COMPOSE[@]}" --profile observability up -d --no-deps --force-recreate alloy
    else
      echo "GRAFANA_CLOUD_API_TOKEN is not set in .env; skipping Grafana Alloy (docs/observability.md)."
    fi
    # HTTPS is optional until the Cloudflare Origin Certificate is on the VM (docs/deployment.md, "HTTPS").
    if [ -s proxy/certs/origin.pem ] && [ -s proxy/certs/origin.key ]; then
      # Recreated every time so a changed Caddyfile or certificate is picked up.
      log "Starting the HTTPS proxy"
      "${COMPOSE[@]}" --profile https up -d --no-deps --force-recreate proxy
    else
      echo "No certificate in proxy/certs/; skipping the HTTPS proxy (docs/deployment.md, \"HTTPS\")."
    fi
    log "Starting the backup pruner"
    "${COMPOSE[@]}" --profile maintenance up -d --no-deps backup-pruner
    docker image prune -f > /dev/null
    log "Deployed $DEPLOY_SHA"
    exit 0
  fi

  echo "The API did not become ready. Last log lines:" >&2
  "${COMPOSE[@]}" logs --tail 80 application >&2 || true

  if [ -n "$PREVIOUS_IMAGE" ]; then
    log "Rolling back to $PREVIOUS_IMAGE"
    BACKEND_IMAGE="$PREVIOUS_IMAGE" start_backend
    if BACKEND_IMAGE="$PREVIOUS_IMAGE" wait_until_ready; then
      echo "Rollback is healthy. The database keeps the new migrations; the backup is $APP_DIR/$BACKUP_FILE." >&2
    else
      echo "Rollback did not become ready either. Check the server now." >&2
    fi
  fi
  exit 1
}

main < /dev/null
