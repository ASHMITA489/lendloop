import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { adminMutation, adminQuery } from "./lib/auth";
import { LIMITS } from "./lib/constants";
import { fail } from "./lib/errors";
import { declinePendingRequests, loanView } from "./lib/loanHelpers";
import { requireDay } from "./lib/validators";
import { vLoanStatus, vRole } from "./schema";

export const allLoans = adminQuery({
  args: { status: v.optional(vLoanStatus), today: v.string() },
  handler: async (ctx, args) => {
    const { status } = args;
    const today = requireDay(args.today);
    const loans = status
      ? await ctx.db
          .query("loans")
          .withIndex("by_status_endDate", (q) => q.eq("status", status))
          .order("desc")
          .take(LIMITS.listPageSize)
      : await ctx.db.query("loans").order("desc").take(LIMITS.listPageSize);
    return await Promise.all(loans.map((loan) => loanView(ctx, loan, today)));
  },
});

/** Admin needs emails to identify accounts; regular users never see them. */
export const listUsers = adminQuery({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("users").order("desc").take(LIMITS.listPageSize);
    return users.map((u) => ({
      _id: u._id,
      name: u.name,
      email: u.email,
      role: u.role,
      isTrustedLender: u.isTrustedLender,
      createdAt: u.createdAt,
    }));
  },
});

export const removeListing = adminMutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const tool = await ctx.db.get(toolId);
    if (!tool) fail("NOT_FOUND", "Listing not found.");
    if (tool.isRemoved) return; // idempotent
    // Active loans continue until returned; open requests are declined.
    await declinePendingRequests(ctx, toolId);
    await ctx.db.patch(toolId, {
      isRemoved: true,
      removedBy: ctx.user._id,
      removedAt: Date.now(),
    });
  },
});

export const setTrustedLender = adminMutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    const target = await ctx.db.get(userId);
    if (!target) fail("NOT_FOUND", "User not found.");
    await ctx.db.patch(userId, { isTrustedLender: trusted });
  },
});

/** Failed webhook deliveries and n8n-reported errors, so nothing fails silently. */
export const automationHealth = adminQuery({
  args: {},
  handler: async (ctx) => {
    const failedEvents = await ctx.db
      .query("automationEvents")
      .withIndex("by_status", (q) => q.eq("status", "failed"))
      .order("desc")
      .take(50);
    const pendingEvents = await ctx.db
      .query("automationEvents")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .take(100);
    const workflowErrors = await ctx.db.query("automationErrors").order("desc").take(50);
    return {
      pendingCount: pendingEvents.length,
      failedEvents: failedEvents.map((e) => ({
        _id: e._id,
        loanId: e.loanId,
        type: e.type,
        attempts: e.attempts,
        lastError: e.lastError,
        createdAt: e.createdAt,
      })),
      workflowErrors: workflowErrors.map((e) => ({
        _id: e._id,
        workflow: e.workflow,
        node: e.node,
        message: e.message,
        createdAt: e.createdAt,
      })),
    };
  },
});

/** Re-queue a failed webhook after fixing the cause (e.g. n8n was down). */
export const retryEvent = adminMutation({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get(eventId);
    if (!event) fail("NOT_FOUND", "Event not found.");
    if (event.status !== "failed") fail("CONFLICT", "Only failed events can be retried.");
    await ctx.db.patch(eventId, { status: "pending", attempts: 0, lastError: undefined });
    await ctx.scheduler.runAfter(0, internal.webhooks.deliver, { eventId });
  },
});

/**
 * Operator-only role change. Not callable from the browser; run with:
 *   npx convex run admin:setRole '{"email":"you@example.com","role":"admin"}'
 */
export const setRole = internalMutation({
  args: { email: v.string(), role: vRole },
  handler: async (ctx, { email, role }) => {
    const normalized = email.trim().toLowerCase();
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", normalized))
      .first();
    if (!user) throw new Error(`No user with email ${normalized} (they must sign in once first).`);
    await ctx.db.patch(user._id, { role });
    return { userId: user._id, role };
  },
});
