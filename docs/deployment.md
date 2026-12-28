# Deployment and CI/CD

The backend runs on a Google Compute Engine VM with docker compose (Postgres, migrations, API, MCP). The frontend is on Vercel. GitHub Actions tests every push and deploys the backend when `main` changes.

## Pipeline

```
push / pull request (any branch)
  └─ CI (.github/workflows/ci.yml)
       backend: npm ci, lint, jest on a Postgres 16 service
       frontend: npm ci, lint, vite build
       backend Docker image builds
       npm audit of production dependencies (blocking: high and critical)
        │
        ├─ failed ──> notify.yml: Slack message + GitHub issue labelled ci-failure (+ GitHub's email)
        │
        └─ passed on a push to main
             └─ Deploy backend (.github/workflows/deploy.yml), environment "production"
                  1. build the image once, push to Artifact Registry as backend:<commit sha>
                  2. log in to Google with Workload Identity Federation (no stored key)
                  3. gcloud compute ssh --tunnel-through-iap, then on the VM (scripts/deploy/remote-deploy.sh):
                       fetch the commit, fast-forward the VM's main
                       pull the image
                       pg_dump backup to backups/ (newest 10 kept, none older than 30 days)
                       run migrations (compose "migrate" service)
                       switch the API container to the new image
                       wait for /health/ready; if it never gets ready, put the previous image back
```

A failed deploy notifies the same way as a failed CI run. The issue closes itself on the next green run of that workflow on that branch.

**Migrations are never rolled back automatically.** Write them so the previous app version still works (add columns and tables first; remove old ones in a later deploy). If a deploy needs the data back, the pre-migration dump is in `backups/` on the VM.

## One-time setup

1. On the VM, check that `$VM_APP_DIR` is a clean clone of this repo with `.env` filled in, and that `docker compose version` is v2.20 or newer.
2. From Cloud Shell or any machine with `gcloud` logged in as a project owner, run:
   ```bash
   PROJECT_ID=<project> ZONE=<zone> VM_NAME=<instance> VM_APP_DIR=<path of the clone on the VM> \
     bash scripts/gcp/setup-github-deploy.sh
   ```
   It creates the Artifact Registry repository, the `github-deployer` service account, the Workload Identity provider (trusting only this repository's `production` environment), turns on OS Login for the VM, opens SSH from Google's IAP range only and blocks ports 3332, 3333 and 8080. If `gh` is logged in it also sets the repository variables and the `production` environment.
3. Optional: add the repository secret `SLACK_WEBHOOK_URL` (a Slack incoming webhook) for Slack messages.
4. Optional: in Settings > Branches, require the CI checks before merging into `main`.

Repository variables used by the deploy: `GCP_PROJECT_ID`, `GCP_REGION`, `ARTIFACT_REPOSITORY`, `GCE_INSTANCE`, `GCE_ZONE`, `VM_APP_DIR`, `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_DEPLOY_SERVICE_ACCOUNT`.

`notify.yml` and `deploy.yml` use `workflow_run`, which GitHub only runs from the default branch: they start working once they are merged into `main`.

## Day to day on the VM

The pipeline owns the API container. Do not `git pull` and `docker compose up --build` by hand any more; push to `main` instead.

```bash
cd $VM_APP_DIR
cat .deploy/current-image .deploy/current-sha        # what is running
export BACKEND_IMAGE=$(cat .deploy/current-image)
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f application
docker compose -f docker-compose.yml -f docker-compose.prod.yml restart application
```

Redeploy an older commit of `main`: Actions > Deploy backend > Run workflow, and give the commit SHA.

Lost the VM, the disk or data since the last deploy? Use the daily disk snapshots: [backups.md](backups.md).

Restore the database from a pre-deploy backup (stops writes while it runs):

```bash
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < backups/<file>.dump
```

Reach Postgres from your laptop (it only listens on the VM's localhost now):

```bash
gcloud compute ssh <instance> --zone <zone> --tunnel-through-iap -- -L 3333:localhost:3333
```

## Database roles

| Role | Used by | May |
|---|---|---|
| `POSTGRES_USER` (superuser) | migrations, backups, Grafana Alloy | everything |
| `zenvyro_app` | the API and its worker | read and write rows; not the schema, `schema_migrations` or `mcp_requests` |
| `zenvyro_mcp` | the MCP server | read two tables, write its request log |

`zenvyro_app` comes from migration 026. Its password is `APP_DATABASE_PASSWORD` in `.env`: the first deploy creates it, and the `migrate` service sets it on every run. To rotate it, delete that line from `.env` on the VM and redeploy.

New tables get the right grants by themselves when a migration creates them as the owner. The backend tests run as `zenvyro_app`, so a missing grant fails in CI. The deploy log shows which role the API is connected as.

## Migrations

The deploy runs the `migrate` service with the new image, after the backup and before it switches the API. How to write one, and why a deploy must never need the new API at the same moment: [migrations.md](migrations.md).

## Job worker

AI replies, draft reviews, emails and clean-up run as background jobs. By default the API process runs them. To run them in their own container, so heavy AI work cannot slow the website down (#179):

1. Check the free memory on the VM (`free -m`). The worker needs about 150 MB more, plus room for work in progress.
2. Add `SEPARATE_WORKER=true` to `.env` on the VM and run the deploy again.

The API then stops running jobs, and live updates from the worker reach the browser through Postgres (`LISTEN/NOTIFY`). To go back, delete the line and deploy again. In Grafana the worker's traces and metrics have the service name `zenvyro-worker`.

## MCP server (off)

The MCP server is switched off since 26/12/2026 and will be redesigned. Its compose service has the `mcp` profile, so deploys and a plain `docker compose up` do not start it, and `/mcp/` answers 502.

## HTTPS

Request path: browser -> Vercel (rewrites in `frontend/vercel.json`) -> Cloudflare -> `proxy` container on the VM (port 8443) -> `application` or `mcp`.

- DNS for `zenvyro.site` is on Cloudflare. `api.zenvyro.site` is an A record to the VM, proxied (orange cloud). SSL/TLS mode: **Full (strict)**.
- Ports 80 and 443 on the VM belong to another project, so the proxy listens on 8443, one of the HTTPS ports Cloudflare proxies.
- The certificate is a Cloudflare Origin Certificate (valid 15 years, trusted only by Cloudflare). It lives on the VM only, in `proxy/certs/origin.pem` and `proxy/certs/origin.key` (mode 600, git ignores them). The deploy starts the proxy only when both files exist.
- GCP firewall: 8443 is open to the Cloudflare ranges only (https://www.cloudflare.com/ips/, the same list as `trusted_proxies` in `proxy/Caddyfile`). If Cloudflare publishes new ranges, update both.
- Client IP: Vercel sends the visitor in `X-Forwarded-For`, Cloudflare appends Vercel, Caddy appends Cloudflare. So `TRUST_PROXY_HOP_COUNT=3` in `.env`. Caddy drops `X-Forwarded-For` from anyone that is not Cloudflare.
- Check from anywhere: `curl https://api.zenvyro.site:8443/health/ready`.
- Ports 4000 (API) and 4100 (MCP) listen on localhost only and have no firewall rule (removed 23/12/2026). Only the proxy reaches them, over the compose network.

## Health endpoints

- `GET /health/live`: the process answers. Used by the Docker healthcheck.
- `GET /health/ready`: the API can reach the database (503 otherwise). Used by the deploy.

They are not under `/api`, so the Vercel proxy does not expose them.

## Shutdown

On SIGTERM (every deploy, or `docker compose stop`) the API shuts down gracefully (`backend/src/lifecycle/gracefulShutdown.js`):

1. `/health/ready` turns 503 (`"status": "stopping"`).
2. New connections are refused and in-flight requests get up to 15 s to finish.
3. Sockets are disconnected, so widgets and the staff app reconnect to the new container.
4. Running jobs get 8 s to finish, and the rest go back to the queue at once.
5. Telemetry is flushed and the database pool closed.

If a step hangs, the process exits after 25 s, before Docker's `stop_grace_period` of 30 s.

## Monitoring

Traces, metrics, logs, the Grafana dashboard and alert rules: see [observability.md](observability.md).
