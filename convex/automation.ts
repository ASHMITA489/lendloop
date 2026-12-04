/**
 * Internal functions behind the n8n HTTP endpoints (convex/http.ts).
 * Not callable from the browser: only the HMAC-verified HTTP actions use them.
 */
import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { firstName } from "./lib/auth";
import { daysInclusive } from "./lib/dates";

const MAX_OVERDUE_BATCH = 100;

/**
 * Approved loans whose end date has passed, minus those already reminded
 * successfully today, so a re-run of the daily job never double-sends.
 * Data minimization: only what a reminder email needs.
 */
export const overdueLoans = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_endDate", (q) => q.eq("status", "approved").lt("endDate", today))
      .take(MAX_OVERDUE_BATCH);

    const result = [];
    for (const loan of loans) {
      const reminded = await ctx.db
        .query("reminders")
        .withIndex("by_loan_date", (q) => q.eq("loanId", loan._id).eq("reminderDate", today))
        .unique();
      if (reminded?.status === "sent") continue;

      const [tool, borrower, lender] = await Promise.all([
        ctx.db.get(loan.toolId),
        ctx.db.get(loan.borrowerId),
        ctx.db.get(loan.lenderId),
      ]);
      if (!borrower?.email) continue;
      result.push({
        loanId: loan._id,
        toolName: tool?.name ?? "a borrowed tool",
        endDate: loan.endDate,
        daysOverdue: daysInclusive(loan.endDate, today) - 1,
        borrower: { firstName: firstName(borrower), email: borrower.email },
        lenderFirstName: firstName(lender),
      });
    }
    return result;
  },
});

/**
 * Idempotent write-back keyed on (loanId, reminderDate).
 * - first write for the day      -> insert
 * - retry of the same result      -> no-op, reported as duplicate
 * - "sent" after an earlier "failed" -> upgrade to sent
 */
export const recordReminder = internalMutation({
  args: {
    loanId: v.string(),
    reminderDate: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    executionId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    const loan = loanId ? await ctx.db.get(loanId) : null;
    if (!loanId || !loan) return { ok: false as const, error: "unknown loan" };

    const existing = await ctx.db
      .query("reminders")
      .withIndex("by_loan_date", (q) => q.eq("loanId", loanId).eq("reminderDate", args.reminderDate))
      .unique();

    if (existing) {
      if (existing.status === "failed" && args.status === "sent") {
        await ctx.db.patch(existing._id, {
          status: "sent",
          executionId: args.executionId,
          createdAt: Date.now(),
        });
        return { ok: true as const, duplicate: false };
      }
      return { ok: true as const, duplicate: true };
    }

    await ctx.db.insert("reminders", {
      loanId,
      reminderDate: args.reminderDate,
      status: args.status,
      executionId: args.executionId,
      createdAt: Date.now(),
    });
    return { ok: true as const, duplicate: false };
  },
});

/** Idempotent on the n8n execution id, so the error workflow can safely retry. */
export const recordWorkflowError = internalMutation({
  args: {
    executionId: v.string(),
    workflow: v.string(),
    node: v.optional(v.string()),
    message: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationErrors")
      .withIndex("by_executionId", (q) => q.eq("executionId", args.executionId))
      .unique();
    if (existing) return { duplicate: true };
    await ctx.db.insert("automationErrors", { ...args, createdAt: Date.now() });
    return { duplicate: false };
  },
});
