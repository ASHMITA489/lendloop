# What I would change to run LendLoop in production

Ordered roughly by priority.

## 1. Infrastructure and secrets
- **Clerk and Convex production instances** on a custom domain; separate dev, staging and
  prod deployments, with deploys only from CI (`npx convex deploy` with a deploy key held
  in the CI secret store).
- **n8n off the laptop:** a managed n8n, or self-hosted on ECS/Fargate with Postgres
  (not SQLite).
  - Task runners in **external** mode with sandboxing.
  - Behind HTTPS with SSO, and the editor reachable only via VPN or IP allowlist.
  - Only `/webhook/*` exposed publicly.
  - `N8N_SECURE_COOKIE=true`, a pinned image version instead of `latest`, and regular
    upgrades.
- **Secrets in a manager** (AWS Secrets Manager / SSM), injected at deploy time.
  - **Key rotation:** add a key id to the signature header (`X-LendLoop-Key-Id`) and accept
    the current and previous key during a rotation window.
  - Replace `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` with a custom n8n node or credential type
    for HMAC, so secrets aren't readable from arbitrary Code nodes.
- **Real email provider** (SES / Postmark) with SPF, DKIM and DMARC; credentials in the
  n8n credential store; bounce and complaint handling; unsubscribe and notification
  preferences per user.

## 2. Security hardening
- **Webhook replay store:** with multiple n8n workers, move event-id dedup from workflow
  static data to a shared store (Redis/Postgres) with a TTL. Also reject reused timestamp
  and signature pairs.
- **Rate limiting** on Convex mutations (e.g. the `@convex-dev/rate-limiter` component)
  and on the public webhook (WAF / API gateway).
- **Audit log table** for admin actions (who removed which listing, who changed trust or
  roles, and why) and for role changes, exportable to CloudTrail or a SIEM.
- **Clerk webhooks** (signed with Svix) to sync user updates and deletions. On deletion:
  anonymize loans, remove listings, and purge reminders and outbox rows.
- **Content Security Policy** and security headers (Clerk's CSP helper), plus a dependency
  and secret scan in CI (Dependabot / `npm audit` / gitleaks, alongside `check:secrets`).
- MFA required for admins, and admin access reviewed periodically.

## 3. Reliability
- The outbox already retries with backoff. In production I'd add:
  - a scheduled **sweeper** (Convex cron) that re-queues events stuck in `pending`, in
    case a scheduled action itself is lost
  - a dead-letter view with bulk retry
  - alerting when the failed count is above 0 for more than N minutes
- **Respond-then-process** in n8n if notification volume grows: reply 202 after signature
  verification and send mail from a queue. Today the reply waits for the email so Convex
  gets an end-to-end acknowledgement, which is simpler but couples the two latencies.
- Overdue job: paginate beyond 100 loans and batch sends. Make the schedule
  time-zone-aware per user.
- Backups and restore drills (Convex export to S3), and n8n workflows managed in Git
  (source control or `n8n:export` in CI).

## 4. Observability
- **Sentry** in Next.js and Convex actions, with PII scrubbing.
- **Datadog** (or Convex log streams → Datadog): structured logs with event ids and
  execution ids as correlation keys from the app through Convex and n8n to email.
- Dashboards: outbox lag, delivery success rate, n8n execution failures, reminder counts.
- Synthetic check: a canary event through the whole pipeline every hour.

## 5. Product and data
- **Data retention policy:** purge declined or cancelled loans and automation logs after N
  months; keep returned loans only as long as needed for trust and safety.
- Per-user time zones and an explicit pickup/return handshake (both parties confirm).
- Notification preferences (email, Slack, none) with per-event opt-out.
- Pagination and search on tool lists; the current cap is 200 items per query.
- Accessibility audit (axe) and end-to-end tests (Playwright) for the main flows.
