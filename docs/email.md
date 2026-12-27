# Email

Zenvyro sends transactional email through [Resend](https://resend.com) (#200). Code: `backend/src/email/`.

## How it works

- `emailTemplates.js`: the templates (`invitation`, `passwordReset`, `emailVerification`, `escalationAlert`). Each returns a subject, a plain-text and an HTML version. Values are escaped in the HTML.
- `emailTransport.js`: the Resend adapter (plain HTTPS, no SDK) and an in-memory transport for tests. With `EMAIL_PROVIDER` unset, there is no transport and email is off.
- `emailDeliveryJob.js`: the `email_delivery` job queue. Code that sends an email calls `enqueueEmail(client, { businessId, template, recipient, data })` inside the transaction of the write it is about, so the email exists only if that write commits.
  - Up to 6 attempts, 5 s backoff doubling up to 10 min. Rejections that a retry cannot fix (for example 422 or an unverified domain) fail the job at once.
  - The job id is Resend's idempotency key, so a retried job never sends twice.
  - The payload holds the recipient and the link (an invitation token exists nowhere else in clear). Once the job is sent or has failed for good, the payload is replaced by `{ template, isRedacted: true }`.

## What sends email today

| Email | Status |
| --- | --- |
| Staff invitation | Sent when email is on. The API no longer returns the link to the inviter. |
| Password reset | Sent by `POST /api/authentication/forgot-password` (#201). The link works once, for one hour. |
| Email verification | Template ready; flow to come. |
| Escalation alert | Sent 2 minutes after a conversation needs a person, if no colleague has acted on it (#224). To the assignee, or to everyone who has these emails on. At most one per person every 10 minutes. |

## Configuration (`.env` on the VM)

| Variable | Value |
| --- | --- |
| `EMAIL_PROVIDER` | `resend` to turn email on. |
| `RESEND_API_KEY` | A Resend key with "Sending access" for `zenvyro.site`. Secret. |
| `EMAIL_FROM` | Default `Zenvyro <no-reply@zenvyro.site>`. |
| `EMAIL_REPLY_TO` | Optional. |
| `STAFF_APP_BASE_URL` | The address links point to, `https://www.zenvyro.site` in production. |

With `EMAIL_PROVIDER=resend` and no key, the API refuses to start, so a typo cannot silently turn email off.

## Domain

`zenvyro.site` is verified in Resend (region eu-west-1, Ireland). Its DKIM and SPF records are in Cloudflare DNS, not proxied.

## Sub-processor

Resend (Resend, Inc.) receives each recipient's email address and the email content. It belongs on the sub-processor list (#204).

## Checking a delivery

- Resend dashboard, **Emails**: every message and its status (delivered, bounced).
- Database: `SELECT id, status, attempt_count, last_error FROM jobs WHERE queue_name = 'email_delivery' ORDER BY created_at DESC LIMIT 20;`

## Email verification (#205)

- A new owner gets an `emailVerification` email at sign-up with a link to `/verify-email#token=...`. The link works once, for 24 hours. A signed-in user can ask for a new one (`POST /api/authentication/verification-email`, 3 per hour), which makes the old link stop working.
- `POST /api/authentication/verify-email` with `{ token }` confirms the address. It needs no session, so the link works in any browser.
- These also count as proof of the address: accepting an invitation that was emailed (`user_invitations.is_emailed`), and resetting the password.
- **Until the owner confirms**, the widget refuses new chats (403) and AI mode cannot be switched on: neither the AI default mode nor hand-to-AI on a conversation. Staff can still sign in and set everything else up. `GET /api/business` returns `isOwnerEmailVerified`.
- **A sign-up still unconfirmed after 7 days** is deleted with its workspace by the `workspace_deletion` sweep. This frees the email address. The audit log records the reason (`email_not_verified`).
- **Email off** (`EMAIL_PROVIDER` unset, for example in development): accounts are verified at once, because no link could arrive.
- **Existing accounts:** accounts that existed before migration 020 count as verified. A workspace with no owner account, like the seeded demo business, also counts as verified.
