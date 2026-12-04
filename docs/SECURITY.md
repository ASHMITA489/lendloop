# Security & data-minimization decisions

LendLoop is a toy domain, but I built it the way I'd build something that handles
sensitive records: assume the client is hostile, keep authorization next to the data,
send the minimum, and make failures visible.

## 1. Authentication and authorization

| Decision | Why |
|---|---|
| Clerk issues a JWT; Convex verifies it against `CLERK_JWT_ISSUER_DOMAIN` | Identity is proven cryptographically on every call, not trusted from the client |
| **Role is stored in Convex's `users` table**, not in token claims or client state | The user can't influence it; it changes without re-issuing tokens; there's one source of truth |
| All functions built with `userQuery` / `userMutation` / `adminQuery` / `adminMutation` wrappers ([convex/lib/auth.ts](../convex/lib/auth.ts)) | Authorization is structural. A new function can't "forget" the check, and there's one place to review |
| Ownership checked in each mutation (`loadOwnTool`, `loadLoanForParty`, `requireLender`) | RBAC alone isn't enough: a `user` may act only on *their* listings and *their* loans |
| Non-parties get `NOT_FOUND`, not `FORBIDDEN` | Prevents probing which listing or loan ids exist |
| Admin promotion only for a **verified** email in server-side `ADMIN_EMAILS`, or the CLI-only `admin:setRole` | No browser-callable path can grant a role; an unverified email matching the list is not promoted (tested) |
| Loan state machine (`pending → approved → returned`, etc.) enforced server-side | Stops replayed or out-of-order requests from, for example, approving a declined loan |
| Double-booking re-checked at approval time; overlapping pending requests auto-declined | Race-safe: Convex mutations are serializable transactions |
| `proxy.ts` (Clerk) redirects anonymous users away from app pages | A UX convenience only; the security boundary is Convex |

All of the above is covered by tests in [tests/rbac.test.ts](../tests/rbac.test.ts) and
[tests/loans.test.ts](../tests/loans.test.ts), which call the Convex functions directly as
different users, bypassing the UI.

## 2. Input handling

- Convex validators on every argument; categories, conditions, statuses and roles are enums.
- Text is trimmed, length-capped and stripped of control characters.
- Dates must be real `YYYY-MM-DD` values: not in the past, at most 30 days long, and at
  most 180 days ahead.
- Abuse limits: 50 active listings and 20 open requests per user.
- User-generated text is rendered by React (auto-escaped) and HTML-escaped in n8n email
  templates. A tool named `<img onerror=…>` can't inject into an email.
- Errors use a fixed `{ code, message }` shape with user-safe messages, and never
  include other users' data or internals.

## 3. The n8n integration

**Signing, in both directions**
```
X-LendLoop-Timestamp: <unix seconds>
X-LendLoop-Signature: sha256=hex(HMAC_SHA256(secret, timestamp + "." + rawBody))
```
- The timestamp is part of the signed string, and receivers reject anything older than
  5 minutes. Together these provide **replay protection**.
- Signatures are compared in constant time (Web Crypto in Convex, `crypto.timingSafeEqual`
  in n8n).
- **Separate secrets per direction** (`N8N_WEBHOOK_SECRET`, `CONVEX_INBOUND_SECRET`).
  Leaking the one n8n uses to verify Convex doesn't let anyone write into Convex.
- **Fail closed:** if a secret is missing, Convex endpoints return 503 and the outbox marks
  events failed with a clear reason. Nothing is ever sent or accepted unsigned.
- The overdue-loans fetch is a signed **POST** with `{asOf}`, so the signature covers the
  request parameters. A signed GET would only cover the timestamp.
- Inbound endpoints:
  - accept POST + `application/json` only, with a 16 KB cap
  - use strict schemas (unknown fields → 400) and allow only recent dates
  - tell the caller only "invalid signature" and log the actual reason server-side

**Secrets**
- Secrets live in Convex env vars, `.env.n8n` (container env, git-ignored) and the n8n
  credential store, which is encrypted with `N8N_ENCRYPTION_KEY`.
- Workflow Code nodes read `$env.LENDLOOP_*` at runtime; the exported JSON contains only
  variable *names*.
- `npm run setup:secrets` generates 256-bit random secrets and pushes them to Convex
  without printing them.
- `npm run check:secrets` scans the repo, including n8n exports, for key and secret
  patterns. During development it caught the local Convex admin key in `.convex/` before
  that directory was git-ignored.
- `npm run n8n:export` strips runtime data (remembered event ids, owner and project info)
  from exports.

**Least privilege in n8n**
- `NODE_FUNCTION_ALLOW_BUILTIN=crypto` and `NODE_FUNCTION_ALLOW_EXTERNAL=` (empty):
  Code nodes can load `crypto` and nothing else.
- Ports are bound to `127.0.0.1`. The only thing exposed publicly (through the optional
  tunnel) is the webhook, which rejects unsigned requests.

**Idempotency and reliability** (so retries are safe)

| Write | Idempotency key |
|---|---|
| Convex → n8n event | outbox `_id`, sent as `X-LendLoop-Event-Id`; n8n remembers it *after* the email is sent |
| Reminder write-back | unique `(loanId, reminderDate)`; a re-run excludes loans already reminded |
| Error report | n8n `executionId` |

## 4. Data minimization

| Who / what | Sees | Never sees |
|---|---|---|
| Anonymous visitor | name + category of tools available now | owners, descriptions, dates |
| Signed-in user | tool details, owner and borrower **first names** | other users' emails or full names |
| n8n (notification) | event type, the **one** recipient's first name + email, counterpart first name, tool name, dates | the counterpart's email, descriptions, roles, auth ids |
| n8n (reminders) | overdue loan id, tool, end date, borrower first name + email, lender first name | lender email, loan history |
| Admin | member names and emails (needed to moderate) | Clerk ids |

Other measures:
- Listings are soft-deleted, so loan history stays auditable.
- n8n keeps execution data for 7 days (`EXECUTIONS_DATA_MAX_AGE=168`) and forgets
  delivered event ids after 7 days.
- The listing form warns users not to put addresses or phone numbers in descriptions.

## 5. Known limitations (deliberate for a take-home)

- Dates are UTC calendar days, with no per-user time zones.
- In-app identity data (name, email) is a copy refreshed on each sign-in. There's no
  Clerk webhook for deletes or updates yet (see PRODUCTION.md).
- n8n runs in Docker on a laptop, with SQLite and the deprecated internal task-runner
  mode. Fine for local use; PRODUCTION.md covers the hardened setup.
