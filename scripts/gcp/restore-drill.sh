#!/usr/bin/env bash
# Proves that the newest disk snapshot holds a working Zenvyro database (docs/backups.md). Production is not touched.
#
#   PROJECT_ID=my-project ZONE=us-central1-a VM_NAME=my-vm bash scripts/gcp/restore-drill.sh
#
# Optional: SNAPSHOT (default: the newest one).
# Needs gcloud logged in as someone who may create VMs. Takes a few minutes and costs a few cents.
#
# It creates a temporary VM and attaches a disk made from the snapshot. The VM never boots from that disk: the
# snapshot holds every project of the production VM, and booting it would start second copies of them all.
# Only Postgres runs on it, in a container without network. The result (counts, no personal data) comes back
# through the VM's serial console. The VM and both disks are deleted at the end, and by Google after 20 minutes
# if this script is interrupted.
set -euo pipefail

: "${PROJECT_ID:?set PROJECT_ID}" "${ZONE:?set ZONE}" "${VM_NAME:?set VM_NAME}"
DRILL_VM="zenvyro-restore-drill-$(date -u +%Y%m%d-%H%M%S)"
WAIT_SECONDS=600

gc() { gcloud --project "$PROJECT_ID" --quiet "$@"; }

DISK=$(gc compute instances describe "$VM_NAME" --zone "$ZONE" --format='value(disks[0].source.basename())')
SNAPSHOT="${SNAPSHOT:-$(gc compute snapshots list --filter="status=READY AND sourceDisk~/zones/$ZONE/disks/$DISK\$" \
  --sort-by=~creationTimestamp --limit=1 --format='value(name)')}"
[ -n "$SNAPSHOT" ] || { echo "No finished snapshot of $DISK found." >&2; exit 1; }
echo "Snapshot: $SNAPSHOT"

WORK_DIRECTORY=$(mktemp -d)
cleanup() {
  rm -rf "$WORK_DIRECTORY"
  if gc compute instances describe "$DRILL_VM" --zone "$ZONE" --format='value(name)' > /dev/null 2>&1; then
    echo "Deleting $DRILL_VM and its disks"
    gc compute instances delete "$DRILL_VM" --zone "$ZONE" --delete-disks=all
  fi
}
trap cleanup EXIT

# Runs on the temporary VM (Container-Optimized OS). Lines starting with DRILL are read back below.
cat > "$WORK_DIRECTORY/startup.sh" <<'STARTUP'
#!/bin/bash
say() { echo "DRILL $*" > /dev/ttyS0; }
fail() { say "RESULT failed: $*"; exit 1; }
MOUNT=/mnt/disks/restore
mkdir -p "$MOUNT"
# The snapshot was taken from a running VM: mounting replays the file system journal.
mount -o rw,nosuid,nodev /dev/disk/by-id/google-restore-part1 "$MOUNT" || fail "the disk does not mount"
PGDATA_DIRECTORY="$MOUNT/var/lib/docker/volumes/zenvyro_pgdata/_data"
[ -f "$PGDATA_DIRECTORY/PG_VERSION" ] || fail "no Postgres data in the zenvyro_pgdata volume"
VERSION=$(cat "$PGDATA_DIRECTORY/PG_VERSION")
say "Postgres data version $VERSION, $(du -sm "$PGDATA_DIRECTORY" | cut -f1) MB"
docker pull --quiet "postgres:$VERSION-alpine" > /dev/null || fail "could not pull the Postgres image"
docker run -d --name drill --network none -v "$PGDATA_DIRECTORY:/var/lib/postgresql/data" "postgres:$VERSION-alpine" > /dev/null ||
  fail "the Postgres container did not start"
# Only these two values are read from the restored .env; the drill needs no password.
read_setting() { sed -n "s/^$1=//p" "$MOUNT"/home/*/Zenvyro/.env | head -n 1 | tr -d "\"'\r"; }
DB_USER=$(read_setting POSTGRES_USER)
DB_NAME=$(read_setting POSTGRES_DB)
[ -n "$DB_USER" ] && [ -n "$DB_NAME" ] || fail "POSTGRES_USER or POSTGRES_DB not found in the restored .env"
in_db() { docker exec drill "$@"; }
query() { in_db psql -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 -Atc "$1"; }
for attempt in $(seq 1 60); do
  query 'SELECT 1' > /dev/null 2>&1 && break
  [ "$attempt" = 60 ] && fail "Postgres did not become ready"
  sleep 2
done
say "Postgres started and recovered"
TABLES=$(query "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'") || fail "could not list the tables"
[ "$TABLES" -gt 0 ] || fail "the database has no tables"
say "tables: $TABLES"
for table in businesses users customers conversations messages; do
  count=$(query "SELECT count(*) FROM $table") || fail "could not read $table"
  say "$table: $count rows"
done
say "newest message: $(query "SELECT coalesce(to_char(max(created_at) AT TIME ZONE 'UTC', 'DD/MM/YYYY HH24:MI'), 'none') FROM messages") UTC"
# Reads every row of every table, then checks tables and indexes for corruption.
in_db sh -c "pg_dump -U '$DB_USER' -d '$DB_NAME' --format=custom > /dev/null" 2> /dev/null || fail "pg_dump could not read everything"
say "pg_dump read every table"
in_db pg_amcheck -U "$DB_USER" -d "$DB_NAME" --install-missing --heapallindexed > /dev/null 2>&1 || fail "pg_amcheck found corruption"
say "pg_amcheck found no corruption"
say "RESULT passed"
STARTUP

STARTED_AT=$(date +%s)
echo "Creating $DRILL_VM"
gc compute instances create "$DRILL_VM" --zone "$ZONE" --machine-type e2-medium \
  --image-family cos-stable --image-project cos-cloud \
  --create-disk "name=$DRILL_VM-data,source-snapshot=$SNAPSHOT,device-name=restore,mode=rw,auto-delete=yes" \
  --no-service-account --no-scopes \
  --metadata block-project-ssh-keys=TRUE \
  --metadata-from-file "startup-script=$WORK_DIRECTORY/startup.sh" \
  --max-run-duration 20m --instance-termination-action DELETE --format='value(name)' > /dev/null

RESULT=""
while [ $(($(date +%s) - STARTED_AT)) -lt "$WAIT_SECONDS" ]; do
  OUTPUT=$(gc compute instances get-serial-port-output "$DRILL_VM" --zone "$ZONE" 2> /dev/null | tr -d '\r' | grep '^DRILL ' || true)
  RESULT=$(printf '%s\n' "$OUTPUT" | sed -n 's/^DRILL RESULT //p' | tail -n 1)
  [ -n "$RESULT" ] && break
  sleep 5
done
printf '%s\n' "$OUTPUT" | sed 's/^DRILL /  /'
echo "Finished in $(($(date +%s) - STARTED_AT)) s."
[ "$RESULT" = passed ] || { echo "The restore drill did not pass: ${RESULT:-no result in time}" >&2; exit 1; }
