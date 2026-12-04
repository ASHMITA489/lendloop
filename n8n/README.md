# n8n automation

Three workflows, exported from n8n 3.4 with credentials stripped:

| File | Trigger | What it does |
|---|---|---|
| `workflows/01-request-notification.json` | Webhook `POST /webhook/lendloop-loan-events` | Verifies the HMAC signature from Convex, drops duplicate events, emails the **one** affected user, replies 200 / 401 |
| `workflows/02-overdue-reminders.json` | Schedule (daily 09:00 UTC) + manual | Fetches overdue loans from Convex (signed), emails each borrower, writes the reminder status back (signed, idempotent), fails the run if any email failed |
| `workflows/03-error-handler.json` | Error Trigger | Set as the error workflow of the other two. Reports the failure to Convex (shown on the admin page) and emails ops |

`credentials/mailpit-smtp.json` points n8n at the local Mailpit container. Mailpit
needs no authentication, so this file contains **no secret**. A real SMTP provider's
credential would be created in the n8n UI (stored encrypted with `N8N_ENCRYPTION_KEY`)
and is never exported.

## Setup

```bash
npm run setup:secrets          # creates .env.n8n + sets matching Convex env vars
npx convex env set N8N_WEBHOOK_URL http://localhost:5678/webhook/lendloop-loan-events
npm run n8n:up                 # n8n on :5678, Mailpit on :8025
npm run n8n:import             # credential stub + 3 workflows (fixed ids)
npm run n8n:publish            # activates them and restarts n8n
```

Open http://localhost:5678 once to create the local owner account (n8n asks on first visit).
Emails appear in Mailpit at http://localhost:8025.

To run the reminder job immediately instead of waiting for 09:00 UTC:

```bash
npx convex run seed:overdueLoan    # creates an overdue loan to remind about
docker compose exec -e N8N_RUNNERS_BROKER_PORT=5690 n8n n8n execute --id=lendloopRemind01
```

(or open the workflow in the n8n editor and click **Execute workflow**).

## Where the secrets live

| Secret | Stored in | Used by |
|---|---|---|
| `LENDLOOP_WEBHOOK_SECRET` | `.env.n8n` → container env | WF1 verifies Convex's signature |
| `LENDLOOP_INBOUND_SECRET` | `.env.n8n` → container env | WF2/WF3 sign requests to Convex |
| `N8N_ENCRYPTION_KEY` | `.env.n8n` → container env | n8n encrypts stored credentials |
| SMTP login (production) | n8n credential store | Send Email nodes |

Code nodes read secrets with `$env.…` at runtime; the workflow JSON only contains the
variable *names*. `npm run check:secrets` scans the exports to prove it.

## Signing scheme (both directions)

```
X-LendLoop-Timestamp: <unix seconds>
X-LendLoop-Signature: sha256=<hex HMAC-SHA256(secret, timestamp + "." + rawBody)>
X-LendLoop-Event-Id:  <outbox id>      (Convex -> n8n only, idempotency key)
```

Receivers reject a missing or invalid signature and timestamps more than 5 minutes off.
They compare in constant time.

## Reliability

| Failure | What happens |
|---|---|
| n8n down / 5xx / timeout | Convex outbox retries 5× with backoff (30s → 4m), then marks the event **failed** on the admin page (Retry button) |
| n8n rejects the signature (4xx) | Not retried (permanent); marked failed immediately |
| Email server down | Email node retries 3×; the run fails, so the webhook returns 5xx and Convex retries later. The error workflow records the failure in Convex and alerts ops |
| Same event delivered twice | WF1 remembers delivered event ids (7 days) and replies `duplicate: true` without emailing |
| Reminder job re-run / write-back retried | Convex upserts on `(loanId, reminderDate)` and omits loans already reminded today |
| Some reminders failed | Each is recorded as `failed`, then the run throws so the error workflow fires. A re-run the same day retries only those loans |

Note: n8n only runs the error workflow for production (trigger/webhook) executions,
not for runs started manually in the editor.
