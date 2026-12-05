# LendLoop

**Borrow what you need. Lend what you don't.**

A neighborhood tool-lending board. Neighbors list tools, request to borrow them for a date
range, and approve, decline and close out loans. n8n handles notifications, overdue
reminders and error reporting.

**Stack:** Next.js 16 (App Router) · Clerk · Convex · n8n (self-hosted, Docker) · Mailpit · TypeScript

**Live demo:** https://lendloop-nine.vercel.app (Vercel + Convex Cloud + Clerk development instance)

| Doc | What's in it |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System diagram, data model, authorization matrix, flows, data minimization |
| [docs/SECURITY.md](docs/SECURITY.md) | Security and data-minimization decisions, and why |
| [docs/PRODUCTION.md](docs/PRODUCTION.md) | What I would change to run this in production |
| [n8n/README.md](n8n/README.md) | Workflows, signing scheme, failure modes |

---

## Features

- **Public page:** tagline, a "Sign in to lend or borrow" button, and a read-only list of
  available tools. Only name and category are shown; the query returns nothing else.
- **Signed-in users:** list tools (name, category, condition, description), browse with a
  category filter and availability status, request a date range, approve or decline
  requests on their own tools, and mark loans returned. Pages: *Browse*, *My listings*,
  *My requests*, *Incoming*.
- **Admins:** remove any listing, view all loans, mark a member as **Trusted Lender**, and
  see failed automations with a Retry button.
- **Automation (n8n):**
  - signed request and status notifications
  - a daily overdue-reminder job with idempotent write-back
  - an error workflow that reports failures to the app
- **Bonus:** each loan shows its automation activity, e.g. *"Overdue reminder sent · 2 days ago"*.

## Architecture in one paragraph

The browser talks only to Convex, with the Clerk JWT attached. **Every Convex function is
built from one of four wrappers (`userQuery`, `userMutation`, `adminQuery`,
`adminMutation`)** that load the caller's role from the database, so authorization can't be
forgotten in a handler. The single exception is the anonymous `listPublic` query.

Loan changes write an **outbox event in the same transaction**. A scheduled action then
delivers it to n8n with an HMAC signature and retries with backoff. n8n calls back into
Convex HTTP endpoints, signed with a *separate* secret. Every write-back is idempotent.
Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```
Next.js (Vercel) ──Clerk JWT──► Convex ──signed webhook──► n8n ──SMTP──► Mailpit
                                  ▲                          │
                                  └──── signed HTTP calls ───┘
```

---

## Local setup

### Prerequisites
- Node.js 20+ and npm (tested with Node 26)
- Docker Desktop (for n8n and Mailpit)
- Free accounts: [Clerk](https://dashboard.clerk.com/sign-up) and [Convex](https://dashboard.convex.dev)

### 1. App + Convex + Clerk

```bash
npm install
npx convex dev            # creates a dev deployment, writes .env.local, keeps running
```

In the Clerk dashboard, create an application, then go to **Integrations → Convex →
Activate**. Clerk's default session token carries no email or name, so also go to
**Configure → Sessions → Customize session token** and add the claims below. Without them,
notifications fail with "Recipient has no email address".

```json
{
  "email": "{{user.primary_email_address}}",
  "email_verified": "{{user.email_verified}}",
  "name": "{{user.full_name}}",
  "given_name": "{{user.first_name}}"
}
```

Then:

```bash
# .env.local (add to what convex dev wrote)
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...

# Convex environment (server-side, not in any file)
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-instance>.clerk.accounts.dev
npx convex env set ADMIN_EMAILS you@example.com     # becomes admin on first sign-in
```

```bash
npm run dev               # http://localhost:3000
```

### 2. n8n + Mailpit

```bash
npm run setup:secrets     # writes .env.n8n with random secrets + sets the matching Convex env vars
npx convex env set N8N_WEBHOOK_URL http://localhost:5678/webhook/lendloop-loan-events
npm run n8n:up            # n8n http://localhost:5678 · Mailpit http://localhost:8025
npm run n8n:import        # Mailpit credential stub + the 3 workflows
npm run n8n:publish       # activate them
```

Open http://localhost:5678 once to create the local n8n owner account. All email lands in
Mailpit at http://localhost:8025.

> The defaults assume a **local** Convex backend (`npx convex dev` → "local deployment").
> With a **cloud** dev deployment, set `LENDLOOP_CONVEX_SITE_URL` in `.env.n8n` to your
> `https://<name>.convex.site`. Then run `docker compose --profile tunnel up -d` and set
> `N8N_WEBHOOK_URL` to the printed `https://….trycloudflare.com/webhook/lendloop-loan-events`.

### 3. Try it

```bash
npx convex run seed:demo          # a few neighbors and tools
npx convex run seed:overdueLoan   # an overdue loan for the reminder workflow
docker compose exec -e N8N_RUNNERS_BROKER_PORT=5690 n8n n8n execute --id=lendloopRemind01
```

Sign in with two accounts (e.g. two browser profiles), list a tool with one and request it
with the other. Watch the emails arrive in Mailpit and the activity appear on the loan.
Stop Mailpit (`docker compose stop mailpit`) to see a failure show up on the admin page.

### Deploying (Vercel + Convex Cloud)

1. Convex dashboard → **Production** → Settings → generate a deploy key with only
   `deployment:deploy` (least privilege: it can push code but not read data or env vars).
2. Import the repo in Vercel and set `CONVEX_DEPLOY_KEY`,
   `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`. `vercel.json` runs
   `npx convex deploy --cmd 'npm run build'`, so each build deploys the backend and injects
   `NEXT_PUBLIC_CONVEX_URL`.
3. Set the production Convex env vars (`--deployment <name>`): `CLERK_JWT_ISSUER_DOMAIN`,
   `ADMIN_EMAILS` and `APP_URL`, plus `npm run setup:secrets -- --deployment <name>` for the
   shared secrets.
4. n8n for the hosted app: set `LENDLOOP_CONVEX_SITE_URL=https://<name>.convex.site` in
   `.env.n8n`, then:
   ```bash
   docker compose --profile tunnel up -d
   npm run tunnel:sync -- <name>     # points N8N_WEBHOOK_URL at the current tunnel URL
   ```
   The quick tunnel gets a new URL whenever it restarts, so re-run `tunnel:sync` after a
   reboot. While the laptop is off, notifications are marked **failed** on the admin page
   and can be retried. They are never lost silently.

### Checks

```bash
npm test                  # 31 tests: RBAC, loan rules, webhook delivery/retries, signed endpoints
npm run typecheck
npm run lint
npm run check:secrets     # scans the repo (incl. n8n exports) for secrets
```

---

## Environment variables

| Where | Variable | Purpose |
|---|---|---|
| `.env.local` | `NEXT_PUBLIC_CONVEX_URL`, `CONVEX_DEPLOYMENT` | Written by `npx convex dev` |
| `.env.local` | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk frontend key (public) |
| `.env.local` | `CLERK_SECRET_KEY` | Clerk server key, used by `proxy.ts` |
| Convex env | `CLERK_JWT_ISSUER_DOMAIN` | Clerk issuer that Convex trusts |
| Convex env | `ADMIN_EMAILS` | Comma-separated **verified** emails promoted to admin on sign-in |
| Convex env | `N8N_WEBHOOK_URL` | Where the outbox delivers events |
| Convex env | `N8N_WEBHOOK_SECRET` | Signs Convex → n8n (= `LENDLOOP_WEBHOOK_SECRET`) |
| Convex env | `CONVEX_INBOUND_SECRET` | Verifies n8n → Convex (= `LENDLOOP_INBOUND_SECRET`) |
| Convex env | `APP_URL` | Public app URL |
| `.env.n8n` | `N8N_ENCRYPTION_KEY` | Encrypts n8n's credential store |
| `.env.n8n` | `LENDLOOP_WEBHOOK_SECRET`, `LENDLOOP_INBOUND_SECRET` | Shared secrets (see above) |
| `.env.n8n` | `LENDLOOP_CONVEX_SITE_URL` | Convex HTTP actions URL as seen from the container |
| `.env.n8n` | `LENDLOOP_APP_URL`, `LENDLOOP_MAIL_FROM`, `LENDLOOP_OPS_EMAIL` | Email links, sender, ops alerts |

Templates: [.env.example](.env.example), [.env.n8n.example](.env.n8n.example). All real
`.env*` files and the local Convex state (`.convex/`, which holds an admin key) are
git-ignored.

---

## Security and data minimization (summary)

Full reasoning: [docs/SECURITY.md](docs/SECURITY.md).

- **Authorization lives in Convex, not the UI.**
  - Role comes from the database, never from the client.
  - Ownership is checked in every mutation.
  - Loans you're not part of return *not found*.
  - Admin promotion requires a verified email in a server-side allowlist.
- **Signed both ways:** HMAC-SHA256 over `timestamp.body`, 5-minute replay window,
  constant-time compare, separate secrets per direction.
  - Missing secrets **fail closed**.
  - Endpoints are POST-only, have strict schemas and a 16 KB cap.
- **Secrets never in code or exports.**
  - Env vars and the n8n credential store only; Code nodes read `$env` at runtime.
  - `npm run check:secrets` proves the exports are clean, and caught the `.convex/` admin key during development.
- **Data minimization:**
  - Anonymous visitors see tool name and category only.
  - Users see each other's *first names* only.
  - Webhooks carry just the one recipient's email.
  - n8n Code nodes can load only `crypto`.
- **Reliability:**
  - Transactional outbox with retries and a visible failed state.
  - Idempotent reminders (`loanId + date`) and error reports (`executionId`).
  - n8n deduplicates events and has an error workflow.
  - Partial reminder failures fail the run loudly.

## Production

See [docs/PRODUCTION.md](docs/PRODUCTION.md) for what I'd change before real users touch it:
managed n8n behind auth, a real email provider, secret rotation, audit logs, observability,
data retention and more.

## How I built this

I used Claude Code, an AI coding assistant, throughout this project, as the brief allows.
I used it to scaffold the project, write first drafts of code and docs, and debug setup
problems. These parts were my own work:

- **Decisions.** I chose the stack setup (free tiers only, self-hosted n8n in Docker,
  Mailpit for email, Vercel + Convex Cloud for the demo). I also decided on the security
  approach: authorization enforced in Convex, signing in both directions with separate
  secrets, a transactional outbox, idempotent write-backs and first-name-only data sharing.
- **Review.** I read and questioned the code and kept going until each part matched how I
  wanted it to behave. For example, I had queries take `today` as an argument instead of
  reading the clock, and I bounded every database read.
- **Testing.** I set up the Clerk, Convex, Vercel and n8n accounts and configuration myself.
  I tested the whole flow end to end:
  - signed webhook → n8n → Mailpit
  - unsigned requests rejected
  - reminders sent exactly once
  - failures reported when Mailpit is down and recovered by retry

I can walk through any part of the code and explain why it is built the way it is.

## Project layout

See [docs/ARCHITECTURE.md § Folder layout](docs/ARCHITECTURE.md#7-folder-layout).
