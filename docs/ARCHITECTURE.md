# LendLoop – Architecture

## 1. System overview

```
                         ┌──────────────────────────────┐
                         │            Clerk             │
                         │  sign-in, sessions, JWT      │
                         └──────────────┬───────────────┘
                                        │ JWT (aud: "convex")
┌───────────────────────┐   queries /   ▼
│  Next.js (Vercel)     │   mutations  ┌───────────────────────────────────────────┐
│  App Router + Clerk   │─────────────►│                 Convex                    │
│  UI only – no secrets │◄─── live ────│  • schema + validators                    │
└───────────────────────┘  subscriptions│  • RBAC wrappers (userQuery/userMutation/ │
                                        │    adminQuery/adminMutation) everywhere   │
                                        │  • outbox: automationEvents               │
                                        │  • httpActions (/api/*), HMAC-verified    │
                                        └───────┬───────────────────────▲───────────┘
                         signed POST (HMAC)     │                       │ signed POST (HMAC)
                    X-LendLoop-Signature        ▼                       │
                                        ┌───────────────────────────────┴───────────┐
                                        │        n8n (Docker, self-hosted)          │
                                        │  WF1 Request Notification  (Webhook)      │
                                        │  WF2 Overdue Reminders     (Schedule)     │
                                        │  WF3 Error Handler         (Error Trigger)│
                                        └───────┬───────────────────────────────────┘
                                                │ SMTP
                                                ▼
                                        ┌───────────────┐
                                        │   Mailpit     │  catches all mail, UI :8025
                                        └───────────────┘
```

Locally, a local Convex backend reaches n8n at `localhost:5678`, and n8n reaches Convex at
`host.docker.internal:3211`. A cloud Convex deployment cannot reach a laptop, so for the
hosted demo n8n is exposed through a free **Cloudflare quick tunnel** (`cloudflared` service
in docker-compose). Exposing the webhook publicly is acceptable only because every request
is HMAC-signed and timestamp-checked.

## 2. Trust boundaries

| Boundary | Who is trusted | Mechanism |
|---|---|---|
| Browser → Convex | Nobody by default | Clerk JWT verified by Convex; role loaded from the `users` table, never from the client |
| Convex → n8n | Holder of `N8N_WEBHOOK_SECRET` | HMAC-SHA256 over `timestamp.body`, 5-minute window, event-id dedup |
| n8n → Convex | Holder of `CONVEX_INBOUND_SECRET` | Same scheme, separate secret (compromise of one direction ≠ the other) |
| n8n → Mailpit | Local network only | Docker network, not exposed beyond localhost |

## 3. Data model

| Table | Purpose | Key indexes |
|---|---|---|
| `users` | Mirror of Clerk identity + **role** + `isTrustedLender` | `by_clerkId`, `by_email` |
| `tools` | Listings; soft-deleted by owner or admin (`isRemoved`, `removedBy`) to keep loan history auditable | `by_owner`, `by_removed_category` |
| `loans` | A borrow request and its lifecycle | `by_tool_status`, `by_borrower`, `by_lender`, `by_status_endDate` |
| `automationEvents` | Outbox for outbound webhooks + activity feed (`_id` = event id) | `by_loan`, `by_status` |
| `reminders` | One row per (loan, day): idempotent write-back | `by_loan_date` (unique) |
| `automationErrors` | Failed n8n runs reported by the error workflow | `by_executionId` (unique) |

Availability is **derived** (an approved loan that has started and not been returned ⇒
"On loan", which includes overdue loans), never stored, so it cannot drift.
Dates are `YYYY-MM-DD` strings in UTC, which compare correctly as strings.

Queries never read the clock: Convex caches a query's result and re-runs it only when its
data or arguments change, so a clock read would leave "On loan" / "Overdue" stale after
midnight. Time-dependent queries take `today` as an argument instead. The client's
`useToday()` hook rolls it over at UTC midnight, and the value only affects the caller's own
view. Mutations, which may read the clock, re-check dates themselves.

### Loan state machine

```
pending ──approve (lender)──► approved ──markReturned (lender/admin)──► returned
   │
   ├──decline (lender)──► declined
   └──cancel (borrower)─► cancelled
```

Any other transition is rejected in the mutation.

## 4. Authorization matrix (enforced in Convex)

| Action | Anonymous | User | Admin |
|---|---|---|---|
| See available tools (name + category) | ✅ | ✅ | ✅ |
| See full tool list with status | – | ✅ | ✅ |
| Create listing | – | ✅ | ✅ |
| Edit / delete listing | – | own only | own only |
| Remove any listing | – | – | ✅ |
| Request to borrow | – | not own tool | not own tool |
| Approve / decline | – | lender only | lender only |
| Cancel request | – | borrower only | borrower only |
| Mark returned | – | lender only | ✅ |
| View all loans | – | – | ✅ |
| Set Trusted Lender | – | – | ✅ |

Roles come only from the `users` table. A new user is always `user`. A **verified** email
listed in the server-side `ADMIN_EMAILS` env var is promoted on sign-in, and operators can
also run `npx convex run admin:setRole '{"email":"…","role":"admin"}'`. No public function
accepts a role.

Callers who are not party to a loan get `NOT_FOUND` (not `FORBIDDEN`), so ids cannot be
probed. The UI hides controls by role, but that is cosmetic: every rule above is tested in
`tests/rbac.test.ts` and `tests/loans.test.ts` against the Convex functions themselves.

## 5. Flows

### 5.1 Request notification (transactional outbox)
1. A mutation (e.g. `loans.approve`) updates the loan **and** inserts an `automationEvents`
   row (`status: pending`) in the same transaction. The row's `_id` is the event id.
2. It schedules `internal.webhooks.deliver` with `ctx.scheduler.runAfter(0, …)`.
3. The action builds a minimal payload, signs it and POSTs to n8n (30 s timeout), with
   `X-LendLoop-Event-Id` as the idempotency key.
4. 2xx ⇒ `delivered`. 5xx / timeout / network error ⇒ retry with backoff
   (30 s, 1 m, 2 m, 4 m; 5 attempts), then `failed`. 4xx (e.g. bad signature) ⇒ `failed`
   immediately. Missing configuration ⇒ `failed` with a clear reason. Failed events show
   on the admin page with a Retry button.
5. n8n verifies signature + timestamp, skips event ids it has already handled, emails the
   single recipient, remembers the id **after** the email is sent, and replies 200.
   If the email fails, n8n replies 5xx so Convex retries later.

### 5.2 Overdue reminders
1. n8n Schedule trigger (daily 09:00 UTC), plus a manual trigger for demos.
2. Signed `POST /api/overdue-loans {asOf}` (POST so the signature covers the date) returns
   approved loans with `endDate < asOf`, **excluding loans already reminded today**.
3. For each loan: send email (continue on error), then signed `POST /api/reminders`
   `{loanId, reminderDate: asOf, status: sent|failed, executionId}`.
4. Convex upserts on `(loanId, reminderDate)`. A retry is a no-op (`duplicate: true`), and
   a later `sent` upgrades an earlier `failed`.
5. If any reminder failed, the run throws so the error workflow fires. A same-day re-run
   retries only the failed ones.

### 5.3 Failure handling
- HTTP nodes: Retry On Fail (3 tries, 5 s apart). Email in WF1: 3 tries, 2 s apart, so it
  finishes inside Convex's 30 s timeout.
- WF1 and WF2 set **Error Workflow = WF3**, which posts to signed
  `POST /api/automation-errors` (idempotent on n8n `executionId`) and emails ops.
- The Convex outbox retries independently of n8n, so an unreachable n8n is caught on the
  sending side too.

## 6. Data minimization

| Data flow | Contains | Deliberately excludes |
|---|---|---|
| Public tool list (anonymous) | tool id, name, category of tools available now | owner, description, condition, dates |
| Signed-in tool list | + condition, description, owner **first name**, trusted badge | owner email, full name |
| Loan views | counterpart **first name**, dates, status, activity | counterpart email |
| Webhook → n8n | event id/type, recipient first name + email, counterpart first name, tool name, dates | counterpart email, descriptions, Clerk ids, roles |
| Overdue list → n8n | loan id, tool name, end date, days overdue, borrower first name + email, lender first name | lender email, history |
| Admin member list | name, email, role, trusted flag | Clerk ids |

## 7. Folder layout

```
app/                    Next.js routes: public page, (app)/ signed-in group, admin
components/             UI kit (components/ui) + feature components
lib/                    client helpers (formatting, error messages, useRun)
convex/
  schema.ts             tables + indexes
  lib/                  auth wrappers, errors, validators, dates, hmac, outbox, helpers
  users.ts tools.ts loans.ts admin.ts     public API (all RBAC-wrapped)
  webhooks.ts           outbox delivery (internal)
  http.ts automation.ts HMAC-verified endpoints for n8n + their internal functions
  seed.ts               CLI-only demo data
  auth.config.ts        Clerk issuer
n8n/workflows/          exported workflows (runtime data stripped)
n8n/credentials/        secret-free Mailpit SMTP credential stub
scripts/                setup-secrets, export-n8n, check-secrets
tests/                  convex-test suites (RBAC, loans, webhooks, HTTP endpoints)
docker-compose.yml      n8n + Mailpit (+ optional cloudflared tunnel)
```

