/**
 * Outbox delivery: Convex -> n8n.
 *
 * - One automationEvents row per state change (written in the same transaction).
 * - deliver() builds a minimal payload, signs it (HMAC-SHA256, see lib/hmac.ts)
 *   and POSTs it to N8N_WEBHOOK_URL with the event id as idempotency key.
 * - Transient failures retry with exponential backoff; after the last attempt
 *   (or on a permanent 4xx) the event is marked failed and shown to admins.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { firstName } from "./lib/auth";
import type { LoanEventType } from "./lib/constants";
import { LIMITS } from "./lib/constants";
import { EVENT_ID_HEADER, SIGNATURE_HEADER, TIMESTAMP_HEADER, signRequest } from "./lib/hmac";

const RECIPIENT: Record<LoanEventType, "lender" | "borrower"> = {
  "loan.requested": "lender",
  "loan.approved": "borrower",
  "loan.declined": "borrower",
  "loan.cancelled": "lender",
  "loan.returned": "borrower",
};

// Must exceed n8n's own email retries (3 tries, 2s apart) so n8n can answer with
// a real 5xx instead of Convex timing out first.
const REQUEST_TIMEOUT_MS = 30_000;
const BASE_BACKOFF_MS = 30_000; // 30s, 60s, 120s, 240s

/**
 * Data minimization: the notifier only needs who to tell, what happened and
 * the dates. No other user's email, no descriptions, no Clerk ids.
 */
export const getDeliveryPayload = internalQuery({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get(eventId);
    if (!event) return null;
    const loan = await ctx.db.get(event.loanId);
    if (!loan) return null;
    const [tool, borrower, lender] = await Promise.all([
      ctx.db.get(loan.toolId),
      ctx.db.get(loan.borrowerId),
      ctx.db.get(loan.lenderId),
    ]);
    const role = RECIPIENT[event.type];
    const recipient = role === "lender" ? lender : borrower;
    const counterpart = role === "lender" ? borrower : lender;
    return {
      status: event.status,
      hasRecipient: Boolean(recipient?.email),
      payload: {
        eventId: event._id,
        type: event.type,
        occurredAt: new Date(event.createdAt).toISOString(),
        recipient: {
          role,
          firstName: firstName(recipient),
          email: recipient?.email ?? "",
        },
        counterpartFirstName: firstName(counterpart),
        loan: {
          id: loan._id,
          toolName: tool?.name ?? "a tool",
          startDate: loan.startDate,
          endDate: loan.endDate,
        },
      },
    };
  },
});

export const recordAttempt = internalMutation({
  args: {
    eventId: v.id("automationEvents"),
    ok: v.boolean(),
    error: v.optional(v.string()),
    permanent: v.optional(v.boolean()),
  },
  handler: async (ctx, { eventId, ok, error, permanent }) => {
    const event = await ctx.db.get(eventId);
    if (!event || event.status !== "pending") return;
    const attempts = event.attempts + 1;

    if (ok) {
      await ctx.db.patch(eventId, {
        status: "delivered",
        attempts,
        deliveredAt: Date.now(),
        lastError: undefined,
      });
      return;
    }
    if (permanent || attempts >= LIMITS.webhookMaxAttempts) {
      await ctx.db.patch(eventId, { status: "failed", attempts, lastError: error });
      console.error(`[webhook] event ${eventId} failed permanently: ${error}`);
      return;
    }
    await ctx.db.patch(eventId, { attempts, lastError: error });
    const delay = BASE_BACKOFF_MS * 2 ** (attempts - 1);
    await ctx.scheduler.runAfter(delay, internal.webhooks.deliver, { eventId });
  },
});

export const deliver = internalAction({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, { eventId }) => {
    const data = await ctx.runQuery(internal.webhooks.getDeliveryPayload, { eventId });
    if (!data || data.status !== "pending") return; // already handled (idempotent)

    const url = process.env.N8N_WEBHOOK_URL;
    const secret = process.env.N8N_WEBHOOK_SECRET;
    if (!url || !secret) {
      await ctx.runMutation(internal.webhooks.recordAttempt, {
        eventId,
        ok: false,
        permanent: true,
        error: "N8N_WEBHOOK_URL or N8N_WEBHOOK_SECRET is not configured",
      });
      return;
    }
    if (!data.hasRecipient) {
      await ctx.runMutation(internal.webhooks.recordAttempt, {
        eventId,
        ok: false,
        permanent: true,
        error: "Recipient has no email address",
      });
      return;
    }

    const body = JSON.stringify(data.payload);
    const { timestamp, signature } = await signRequest(secret, body);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let ok = false;
    let permanent = false;
    let error: string | undefined;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [TIMESTAMP_HEADER]: timestamp,
          [SIGNATURE_HEADER]: signature,
          [EVENT_ID_HEADER]: eventId,
        },
        body,
        signal: controller.signal,
      });
      ok = res.ok;
      if (!ok) {
        error = `n8n responded HTTP ${res.status}`;
        // 4xx (except timeout / rate limit) means retrying the same request won't help.
        permanent = res.status >= 400 && res.status < 500 && ![408, 429].includes(res.status);
      }
    } catch (err) {
      error = controller.signal.aborted
        ? `timed out after ${REQUEST_TIMEOUT_MS}ms`
        : `network error: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      clearTimeout(timer);
    }

    await ctx.runMutation(internal.webhooks.recordAttempt, { eventId, ok, error, permanent });
  },
});
