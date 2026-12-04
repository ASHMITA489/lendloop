import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { signRequest } from "../convex/lib/hmac";
import { day, drill, setup, signIn, type T } from "./helpers";

const SECRET = "inbound-test-secret";

async function signedPost(t: T, path: string, body: unknown, secret = SECRET) {
  const raw = JSON.stringify(body);
  const { timestamp, signature } = await signRequest(secret, raw);
  return t.fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-LendLoop-Timestamp": timestamp,
      "X-LendLoop-Signature": signature,
    },
    body: raw,
  });
}

/** Creates an approved loan that ended `daysAgo` days ago. */
async function overdueLoan(t: T, daysAgo = 2) {
  const ana = await signIn(t, "Ana");
  const ben = await signIn(t, "Ben");
  const toolId = await ana.mutation(api.tools.create, drill);
  const loanId = await ben.mutation(api.loans.request, { toolId, startDate: day(0), endDate: day(1) });
  await ana.mutation(api.loans.approve, { loanId });
  // Move the loan into the past directly (request validation forbids past dates).
  await t.run((ctx) => ctx.db.patch(loanId, { startDate: day(-daysAgo - 3), endDate: day(-daysAgo) }));
  return loanId;
}

beforeEach(() => vi.stubEnv("CONVEX_INBOUND_SECRET", SECRET));
afterEach(() => vi.unstubAllEnvs());

describe("signature enforcement", () => {
  test("rejects unsigned, wrongly signed and stale requests", async () => {
    const t = setup();
    const unsigned = await t.fetch("/api/overdue-loans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ asOf: day(0) }),
    });
    expect(unsigned.status).toBe(401);

    const wrongSecret = await signedPost(t, "/api/overdue-loans", { asOf: day(0) }, "nope");
    expect(wrongSecret.status).toBe(401);

    const raw = JSON.stringify({ asOf: day(0) });
    const stale = await signRequest(SECRET, raw, Date.now() - 10 * 60 * 1000);
    const replay = await t.fetch("/api/overdue-loans", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-LendLoop-Timestamp": stale.timestamp,
        "X-LendLoop-Signature": stale.signature,
      },
      body: raw,
    });
    expect(replay.status).toBe(401);
  });

  test("fails closed when the secret is not configured", async () => {
    vi.stubEnv("CONVEX_INBOUND_SECRET", "");
    const t = setup();
    const res = await signedPost(t, "/api/overdue-loans", { asOf: day(0) });
    expect(res.status).toBe(503);
  });

  test("rejects unknown fields even when signed", async () => {
    const t = setup();
    const res = await signedPost(t, "/api/overdue-loans", { asOf: day(0), extra: 1 });
    expect(res.status).toBe(400);
  });
});

describe("overdue loans", () => {
  test("returns minimal fields for overdue loans only", async () => {
    const t = setup();
    const loanId = await overdueLoan(t);
    const res = await signedPost(t, "/api/overdue-loans", { asOf: day(0) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.count).toBe(1);
    expect(body.loans[0]).toEqual({
      loanId,
      toolName: "Cordless drill",
      endDate: day(-2),
      daysOverdue: 2,
      borrower: { firstName: "Ben", email: "ben@example.com" },
      lenderFirstName: "Ana",
    });
  });
});

describe("reminder write-back", () => {
  test("is idempotent and hides already-reminded loans", async () => {
    const t = setup();
    const loanId = await overdueLoan(t);
    const write = { loanId, reminderDate: day(0), status: "sent", executionId: "42" };

    const first = await (await signedPost(t, "/api/reminders", write)).json();
    const retry = await (await signedPost(t, "/api/reminders", write)).json();
    expect(first).toEqual({ ok: true, duplicate: false });
    expect(retry).toEqual({ ok: true, duplicate: true });

    const rows = await t.run((ctx) => ctx.db.query("reminders").collect());
    expect(rows).toHaveLength(1);

    const overdue = await (await signedPost(t, "/api/overdue-loans", { asOf: day(0) })).json();
    expect(overdue.count).toBe(0); // a re-run today won't email again
  });

  test("a later success upgrades an earlier failure", async () => {
    const t = setup();
    const loanId = await overdueLoan(t);
    await signedPost(t, "/api/reminders", { loanId, reminderDate: day(0), status: "failed" });
    await signedPost(t, "/api/reminders", { loanId, reminderDate: day(0), status: "sent" });
    const rows = await t.run((ctx) => ctx.db.query("reminders").collect());
    expect(rows.map((r) => r.status)).toEqual(["sent"]);
  });

  test("rejects unknown loans and dates outside the window", async () => {
    const t = setup();
    const loanId = await overdueLoan(t);
    expect((await signedPost(t, "/api/reminders", { loanId: "nope", reminderDate: day(0), status: "sent" })).status).toBe(404);
    expect((await signedPost(t, "/api/reminders", { loanId, reminderDate: day(-5), status: "sent" })).status).toBe(400);
  });
});

describe("workflow error reports", () => {
  test("are idempotent per execution", async () => {
    const t = setup();
    const report = { executionId: "exec-1", workflow: "Overdue reminders", node: "Send", message: "SMTP down" };
    await signedPost(t, "/api/automation-errors", report);
    await signedPost(t, "/api/automation-errors", report);
    const rows = await t.run((ctx) => ctx.db.query("automationErrors").collect());
    expect(rows).toHaveLength(1);
  });
});
