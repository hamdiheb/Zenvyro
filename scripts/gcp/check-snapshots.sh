#!/usr/bin/env bash
# Fails when the VM's disk has no recent snapshot (docs/backups.md). Read only.
# Run every day by .github/workflows/backup-check.yml, or by hand:
#
#   PROJECT_ID=my-project ZONE=us-central1-a VM_NAME=my-vm bash scripts/gcp/check-snapshots.sh
#
# Optional: MAX_AGE_HOURS (default 27). Snapshots are taken daily between 01:00 and 05:00 UTC, so after 05:00
# a newest snapshot older than 27 hours means last night's is missing.
set -euo pipefail

: "${PROJECT_ID:?set PROJECT_ID}" "${ZONE:?set ZONE}" "${VM_NAME:?set VM_NAME}"
MAX_AGE_HOURS="${MAX_AGE_HOURS:-27}"
[[ "$MAX_AGE_HOURS" =~ ^[0-9]+$ ]] || { echo "MAX_AGE_HOURS must be a whole number, got '$MAX_AGE_HOURS'." >&2; exit 1; }

gc() { gcloud --project "$PROJECT_ID" --quiet "$@"; }

DISK=$(gc compute instances describe "$VM_NAME" --zone "$ZONE" --format='value(disks[0].source.basename())')
[ -n "$DISK" ] || { echo "Could not find the disk of $VM_NAME." >&2; exit 1; }

NEWEST=$(gc compute snapshots list --filter="status=READY AND sourceDisk~/zones/$ZONE/disks/$DISK\$" \
  --sort-by=~creationTimestamp --limit=1 --format='value(creationTimestamp,name)')
if [ -z "$NEWEST" ]; then
  echo "::error::The disk $DISK has no finished snapshot. See docs/backups.md."
  exit 1
fi

read -r CREATED_AT NAME <<< "$NEWEST"
AGE_SECONDS=$(( $(date +%s) - $(date -d "$CREATED_AT" +%s) ))
echo "Newest snapshot: $NAME, $((AGE_SECONDS / 3600)) h old (limit $MAX_AGE_HOURS h)."
if [ "$AGE_SECONDS" -gt $((MAX_AGE_HOURS * 3600)) ]; then
  echo "::error::The newest snapshot of $DISK is older than $MAX_AGE_HOURS hours. See docs/backups.md."
  exit 1
fi
