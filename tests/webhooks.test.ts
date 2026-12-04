import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { signRequest, verifyRequest } from "../convex/lib/hmac";
import { day, drill, setup, signIn } from "./helpers";

const SECRET = "test-secret-please-ignore";

describe("hmac", () => {
  test("round-trips and rejects tampering, wrong secret and replays", async () => {
    const body = JSON.stringify({ hello: "world" });
    const { timestamp, signature } = await signRequest(SECRET, body);

    expect(await verifyRequest({ secret: SECRET, rawBody: body, timestamp, signature })).toEqual({
      ok: true,
    });
    expect((await verifyRequest({ secret: SECRET, rawBody: body + " ", timestamp, signature })).ok).toBe(false);
    expect((await verifyRequest({ secret: "other", rawBody: body, timestamp, signature })).ok).toBe(false);
    expect(
      (
        await verifyRequest({
          secret: SECRET,
          rawBody: body,
          timestamp,
          signature,
          nowMs: Date.now() + 10 * 60 * 1000,
        })
      ).ok,
    ).toBe(false);
    expect((await verifyRequest({ secret: SECRET, rawBody: body, timestamp: null, signature })).ok).toBe(false);
  });
});

describe("outbox delivery", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("N8N_WEBHOOK_URL", "https://n8n.test/webhook/lendloop");
    vi.stubEnv("N8N_WEBHOOK_SECRET", SECRET);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function requestLoan() {
    const t = setup();
    const ana = await signIn(t, "Ana Lender");
    const ben = await signIn(t, "Ben Borrower");
    const toolId = await ana.mutation(api.tools.create, drill);
    await ben.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    return t;
  }

  const events = (t: Awaited<ReturnType<typeof requestLoan>>) =>
    t.run((ctx) => ctx.db.query("automationEvents").collect());

  test("delivers a signed, minimal payload to the lender", async () => {
    const fetchMock = vi.fn(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const t = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    const body = init.body as string;
    const verified = await verifyRequest({
      secret: SECRET,
      rawBody: body,
      timestamp: headers["X-LendLoop-Timestamp"],
      signature: headers["X-LendLoop-Signature"],
    });
    expect(verified.ok).toBe(true);

    const payload = JSON.parse(body);
    expect(payload.recipient).toEqual({ role: "lender", firstName: "Ana", email: "ana lender@example.com" });
    expect(payload.counterpartFirstName).toBe("Ben");
    expect(JSON.stringify(payload)).not.toContain("ben borrower@example.com"); // no counterpart email
    expect(headers["X-LendLoop-Event-Id"]).toBe(payload.eventId);

    const [event] = await events(t);
    expect(event.status).toBe("delivered");
  });

  test("retries transient failures with backoff, then marks failed", async () => {
    const fetchMock = vi.fn(async () => new Response("down", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const t = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(5);
    const [event] = await events(t);
    expect(event.status).toBe("failed");
    expect(event.attempts).toBe(5);
    expect(event.lastError).toContain("503");
  });

  test("does not retry permanent client errors", async () => {
    const fetchMock = vi.fn(async () => new Response("bad sig", { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    const t = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await events(t))[0].status).toBe("failed");
  });

  test("missing configuration fails visibly instead of silently", async () => {
    vi.stubEnv("N8N_WEBHOOK_URL", "");
    const t = await requestLoan();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const [event] = await events(t);
    expect(event.status).toBe("failed");
    expect(event.lastError).toMatch(/not configured/);
  });
});
