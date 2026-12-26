# Backups and restore

Decision of 26/12/2026 (#227): the daily Google Cloud disk snapshots are the backup. There is no separate nightly `pg_dump` and no Cloud SQL.

## What exists

| Backup | When | Kept | Use it for |
|---|---|---|---|
| Disk snapshot of the whole VM (schedule `default-schedule-1`) | daily, starting between 01:00 and 05:00 UTC | 14 days, also if the disk is deleted | the VM or the database is lost or damaged |
| `backups/pre-deploy-*.dump` on the VM | before each deploy | newest 10, at most 30 days | undoing a bad migration |

- **You can lose up to about 28 hours of data**: everything written since the last snapshot.
- The pre-deploy dumps are on the same disk as the database, so they do not help when the disk is lost.
- A snapshot holds **every project on the VM**, not only Zenvyro, and it holds the `.env` files. Treat a restored disk like production.
- Snapshots are taken while Postgres runs. Postgres repairs itself from its own log on start, as after a power cut. The restore test below checks this.

## Alert

`.github/workflows/backup-check.yml` runs every day at 08:17 UTC and fails when the newest snapshot is older than 27 hours. `notify.yml` then sends the usual Slack message and opens a `ci-failure` issue.

To test the alert: Actions > Backup check > Run workflow with `0` hours. Run it again with the default to close the issue.

## Restore test

```bash
PROJECT_ID=<project> ZONE=<zone> VM_NAME=<instance> bash scripts/gcp/restore-drill.sh
```

It creates a temporary VM, attaches a disk made from the newest snapshot, starts only Postgres on it (no network), counts rows, reads every table and checks the tables and indexes for corruption. Then it deletes the VM and its disks. Production is not touched. Run it every three months and after a Postgres upgrade.

| Date | Snapshot of | Result |
|---|---|---|
| 26/12/2026 | 26/12/2026 02:18 UTC | Passed: Postgres recovered, every table readable, no corruption. Under 2 minutes from start to result |

## Restore the database only

For lost or damaged data while the VM itself works. The database part is what the restore test checks; attaching the disk to the production VM and loading the dump into production **have not been rehearsed**.

**Do not restart the VM while the restored disk is attached.** It is a copy of the boot disk with the same ID, so the VM could start from the old copy.

1. From your computer, make a disk from the snapshot and attach it:
   ```bash
   gcloud compute snapshots list --sort-by=~creationTimestamp --limit=5
   gcloud compute disks create zenvyro-restore --source-snapshot=<snapshot> --zone=<zone>
   gcloud compute instances attach-disk <instance> --disk=zenvyro-restore --device-name=restore --zone=<zone>
   ```
2. On the VM, as root, start a second Postgres on the copy and dump it:
   ```bash
   cd <VM_APP_DIR>
   mkdir -p /mnt/restore && mount -o nosuid,nodev /dev/disk/by-id/google-restore-part1 /mnt/restore
   docker run -d --name restore --network none \
     -v /mnt/restore/var/lib/docker/volumes/zenvyro_pgdata/_data:/var/lib/postgresql/data postgres:16-alpine
   (umask 077; docker exec restore pg_dump -U <POSTGRES_USER> -d <POSTGRES_DB> --format=custom > backups/pre-deploy-restore.dump)
   ```
   The name starts with `pre-deploy-` so the 30-day clean-up also deletes this file.
3. Save the current database too, then stop the API and load the copy:
   ```bash
   export BACKEND_IMAGE=$(cat .deploy/current-image) DEPLOY_SHA=$(cat .deploy/current-sha)
   COMPOSE="docker compose -f docker-compose.yml -f docker-compose.prod.yml"
   (umask 077; $COMPOSE exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > backups/pre-deploy-before-restore.dump)
   $COMPOSE stop application mcp
   $COMPOSE exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --single-transaction' < backups/pre-deploy-restore.dump
   $COMPOSE run --rm --no-deps migrate
   $COMPOSE up -d --no-deps application mcp
   ```
4. Clean up, and only then restart the VM if you need to:
   ```bash
   docker rm -f restore && umount /mnt/restore
   # from your computer
   gcloud compute instances detach-disk <instance> --disk=zenvyro-restore --zone=<zone>
   gcloud compute disks delete zenvyro-restore --zone=<zone>
   ```
5. Do the steps in "After every restore".

## Restore the whole VM

For a lost VM or disk. **Not rehearsed.** The new VM starts every project on the disk, so make sure the old VM is stopped first: two running copies would both send emails and AI replies.

1. Create a boot disk from the snapshot, then a VM from that disk, with the same machine type and network tags as the old VM (the firewall rules use the tags).
2. Turn on OS Login for it (`enable-oslogin=TRUE`), and give `github-deployer` the `roles/compute.osAdminLogin` role on it, or run `scripts/gcp/setup-github-deploy.sh` again.
3. If the public IP changed, update the `api.zenvyro.site` record in Cloudflare, and the records of the other projects on the VM.
4. If the VM name or zone changed, update the GitHub variables `GCE_INSTANCE` and `GCE_ZONE`.
5. Attach the snapshot schedule `default-schedule-1` to the new disk. The new disk has no backups until you do.
6. Check `https://api.zenvyro.site:8443/health/ready`, then run the Backup check workflow the next morning.

## After every restore

**Restoring brings deleted data back.** Repeat every customer and workspace deletion made after the snapshot was taken ([data-requests.md](data-requests.md)). The restored database does not know about them: read `data_request_audit_log` in the damaged database, or in `backups/pre-deploy-before-restore.dump`, if you still can.
