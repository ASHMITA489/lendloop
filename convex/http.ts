/**
 * HTTP endpoints called by n8n. Every route except /api/health:
 *   1. accepts POST only, JSON only, max 16 KB
 *   2. verifies X-LendLoop-Signature = HMAC-SHA256(CONVEX_INBOUND_SECRET, `${timestamp}.${rawBody}`)
 *      with a 5-minute timestamp window (replay protection)
 *   3. validates the body with a strict schema (unknown fields rejected)
 *   4. calls an internal function that is idempotent
 *
 * The inbound secret is different from the outbound one (N8N_WEBHOOK_SECRET),
 * so leaking one direction does not compromise the other.
 * Overdue loans are fetched with POST (not GET) so the request body, and thus
 * the signature, binds the "as of" date.
 */
import { httpRouter } from "convex/server";
import { z } from "zod";
import { internal } from "./_generated/api";
import { httpAction, type ActionCtx } from "./_generated/server";
import { isIsoDate, addDays, todayIso } from "./lib/dates";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifyRequest } from "./lib/hmac";

const MAX_BODY_BYTES = 16 * 1024;

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

const isoDate = z.string().refine(isIsoDate, "must be YYYY-MM-DD");

/** Wraps a handler with method, size, signature and schema checks. */
function signedJsonRoute<S extends z.ZodType>(
  schema: S,
  handler: (ctx: ActionCtx, body: z.infer<S>) => Promise<Response>,
) {
  return httpAction(async (ctx, request) => {
    const secret = process.env.CONVEX_INBOUND_SECRET;
    if (!secret) {
      console.error("[http] CONVEX_INBOUND_SECRET is not configured");
      return json(503, { error: "not configured" });
    }
    if (!request.headers.get("content-type")?.includes("application/json")) {
      return json(415, { error: "expected application/json" });
    }
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > MAX_BODY_BYTES) return json(413, { error: "payload too large" });

    const rawBody = await request.text();
    if (rawBody.length > MAX_BODY_BYTES) return json(413, { error: "payload too large" });

    const verified = await verifyRequest({
      secret,
      rawBody,
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
    });
    if (!verified.ok) {
      // Reason is logged for operators but not returned to the caller.
      console.warn(`[http] rejected ${new URL(request.url).pathname}: ${verified.reason}`);
      return json(401, { error: "invalid signature" });
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return json(400, { error: "invalid JSON" });
    }
    const result = schema.safeParse(parsed);
    if (!result.success) {
      return json(400, { error: "invalid body", issues: result.error.issues.map((i) => i.path.join(".")) });
    }
    return handler(ctx, result.data);
  });
}

/** Dates sent by n8n must be today or yesterday (UTC), e.g. a run that crossed midnight. */
function isRecentDate(date: string) {
  const today = todayIso();
  return date === today || date === addDays(today, -1);
}

const http = httpRouter();

http.route({
  path: "/api/health",
  method: "GET",
  handler: httpAction(async () => json(200, { ok: true })),
});

http.route({
  path: "/api/overdue-loans",
  method: "POST",
  handler: signedJsonRoute(z.strictObject({ asOf: isoDate }), async (ctx, { asOf }) => {
    if (!isRecentDate(asOf)) return json(400, { error: "asOf must be today or yesterday (UTC)" });
    const loans = await ctx.runQuery(internal.automation.overdueLoans, { today: asOf });
    return json(200, { asOf, count: loans.length, loans });
  }),
});

http.route({
  path: "/api/reminders",
  method: "POST",
  handler: signedJsonRoute(
    z.strictObject({
      loanId: z.string().min(1).max(64),
      reminderDate: isoDate,
      status: z.enum(["sent", "failed"]),
      executionId: z.string().max(64).optional(),
    }),
    async (ctx, body) => {
      if (!isRecentDate(body.reminderDate)) {
        return json(400, { error: "reminderDate must be today or yesterday (UTC)" });
      }
      const result = await ctx.runMutation(internal.automation.recordReminder, body);
      if (!result.ok) return json(404, { error: result.error });
      return json(200, result);
    },
  ),
});

http.route({
  path: "/api/automation-errors",
  method: "POST",
  handler: signedJsonRoute(
    z.strictObject({
      executionId: z.string().min(1).max(64),
      workflow: z.string().min(1).max(200),
      node: z.string().max(200).optional(),
      message: z.string().max(2000),
    }),
    async (ctx, body) => {
      const result = await ctx.runMutation(internal.automation.recordWorkflowError, {
        ...body,
        message: body.message || "(no message)",
      });
      return json(200, { ok: true, ...result });
    },
  ),
});

export default http;
