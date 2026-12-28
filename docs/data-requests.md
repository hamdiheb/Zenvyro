# Data subject requests (#203)

How Zenvyro answers a customer who asks for their data (GDPR Article 15) or asks for it to be erased (Article 17), and how a workspace is deleted.

## Who can do what

| Action | Who | Where | When it happens |
|---|---|---|---|
| Export one customer's data | Owner, admin | Conversation page, customer panel, "Export data" | At once (JSON download) |
| Delete one customer | Owner, admin | Conversation page, customer panel, "Delete customer" | At once, permanent |
| Delete the workspace | Owner | Dashboard, Data and privacy | 14 days after the request, unless the owner cancels |
| See the log of the above | Owner, admin | Dashboard, Data and privacy | |

## Export

`POST /api/customers/:customerId/export` returns one JSON document:

- `customer`: name, email, external id, dates
- `conversations`, `messages`, `internalNotes`, `conversationLabels`, `conversationEvents`
- `aiRuns` (with the AI request and response payloads, unless already purged), `messageDrafts`, `messageDraftRevisions`
- `widgetSessions` (ids and dates, never the session token)

Rows keep their database column names. `business_id` is left out. The file goes to the staff member, who checks it before passing it on to the customer: internal notes and AI data are included.

## Customer deletion

`DELETE /api/customers/:customerId` with `{ "customerName": "..." }`. The name must match the customer's, so a slip cannot delete the wrong person. The customer row is deleted and the composite foreign keys cascade to everything in the export. Queued AI replies for their conversations are cancelled. Staff, rules, articles and settings stay.

## Workspace deletion

1. `POST /api/business/deletion` with `{ "businessName": "...", "password": "..." }`. Owner only; 5 wrong tries per 15 minutes.
2. The workspace waits 14 days (`businesses.deletion_due_at`). Meanwhile:
   - the widget is off: no new chats, and open widget sessions stop working
   - the workspace is hidden from the public MCP search
   - staff can still sign in, read and export; every staff member sees a notice with the date
   - the owner gets an email (when email is on) and can cancel: `DELETE /api/business/deletion`
3. When the date passes, the `workspace_deletion` queue (its sweep runs every 5 minutes) deletes the business row; every table cascades from it.

## Audit log

`data_request_audit_log` records every export, customer deletion, workspace deletion request, cancellation and deletion, and every change of the keeping time for conversations. It holds ids, the action, the time and counts, never a name, email or message. It has no foreign keys, so it outlives the customer and the workspace. Rows are append-only and are deleted after 2 years by the same sweep. `GET /api/data-requests` lists the newest 100 for the workspace.

## How long data is kept

The `maintenance` queue (`backend/src/jobs/maintenanceJob.js`) runs every 30 minutes and deletes what has passed its time:

| Data | Kept for |
|---|---|
| Resolved conversations, with everything in them | 24 months after they were resolved. The owner can choose 1 to 120 months: `PUT /api/business/retention` |
| Customers | Deleted with their last conversation when that passes its time |
| Stored AI prompts and answers (`ai_runs` payloads) | 30 days. The counts stay |
| Finished background jobs | 14 days |
| Staff sessions, widget sessions, password, verification and email change links | Until they expire |
| Invitations nobody accepted | 30 days after they expire, so they can be sent again |

Conversations that are not resolved are never deleted automatically. A shorter time takes effect on the next run and cannot be undone; `GET /api/business/retention/preview?months=N` says how many conversations it would delete. Each change is recorded in the audit log.

## Backups

Each deploy saves a database dump in `backups/` on the VM. Dumps older than 30 days are deleted by the deploy and by the `backup-pruner` service (every 6 hours), so deleted data is gone from these dumps within 30 days. The daily disk snapshots are deleted after 14 days. See [backups.md](backups.md).

**Restoring a backup brings deleted data back.** After a restore, repeat every customer deletion and workspace deletion in `data_request_audit_log` made since the dump was taken.

## Visitors who never write

Opening the website chat creates no customer. The name and email from the chat form stay on the widget session until the first message moves them to a customer. If no message comes, the session is deleted with them when it expires, after 30 days (by the `maintenance` queue).

## Not covered here

- Logs and traces in Grafana Cloud never hold message text, names or emails (see `backend/src/observability/logger.js`); they expire with Grafana Cloud's retention.
- Emails already sent through Resend stay in Resend's logs for its retention period.

## Blocking a customer (#166)

`PUT /api/customers/:customerId/block` closes the customer's chat and `DELETE` on the same path opens it again. Owners and admins only, recorded in the activity log. Nothing is deleted.

While blocked, their chat sessions answer 403, open sockets are closed, and AI replies still waiting are cancelled. A customer the website signed (#217) cannot start a new chat either. An anonymous visitor who clears their browser counts as a new visitor: we store no IP address or device id to recognise them.
