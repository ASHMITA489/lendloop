import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { userMutation, userQuery } from "./lib/auth";
import { LIMITS } from "./lib/constants";
import { rangesOverlap, todayIso } from "./lib/dates";
import { fail } from "./lib/errors";
import {
  declinePendingRequests,
  hasApprovedOverlap,
  loanView,
  pendingLoansForTool,
} from "./lib/loanHelpers";
import { enqueueLoanEvent } from "./lib/outbox";
import { assertTransition, requireDay, validateLoanDates } from "./lib/validators";

/**
 * Loads a loan the caller is a party to. Loans the caller is not part of are
 * reported as not found, so ids cannot be probed. Admins may pass `allowAdmin`.
 */
async function loadLoanForParty(
  ctx: QueryCtx,
  loanId: Id<"loans">,
  user: Doc<"users">,
  opts: { allowAdmin?: boolean } = {},
) {
  const loan = await ctx.db.get(loanId);
  const isParty = loan && (loan.borrowerId === user._id || loan.lenderId === user._id);
  const adminOverride = loan && opts.allowAdmin && user.role === "admin";
  if (!loan || !(isParty || adminOverride)) fail("NOT_FOUND", "Request not found.");
  return loan;
}

function requireLender(loan: Doc<"loans">, user: Doc<"users">) {
  if (loan.lenderId !== user._id) fail("FORBIDDEN", "Only the tool's owner can do this.");
}

export const request = userMutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.isRemoved) fail("NOT_FOUND", "Tool not found.");
    if (tool.ownerId === ctx.user._id) fail("INVALID_INPUT", "You can't borrow your own tool.");
    validateLoanDates(startDate, endDate);

    if (await hasApprovedOverlap(ctx, toolId, startDate, endDate)) {
      fail("CONFLICT", "This tool is already booked for some of those dates.");
    }
    const pending = await pendingLoansForTool(ctx, toolId);
    if (pending.length >= LIMITS.maxPendingRequestsPerTool) {
      fail("CONFLICT", "This tool has too many open requests right now. Try again later.");
    }
    if (
      pending.some(
        (l) =>
          l.borrowerId === ctx.user._id &&
          rangesOverlap(l.startDate, l.endDate, startDate, endDate),
      )
    ) {
      fail("CONFLICT", "You already have a pending request for these dates.");
    }
    const myPending = await ctx.db
      .query("loans")
      .withIndex("by_borrower_status", (q) =>
        q.eq("borrowerId", ctx.user._id).eq("status", "pending"),
      )
      .take(LIMITS.maxPendingRequestsPerUser);
    if (myPending.length >= LIMITS.maxPendingRequestsPerUser) {
      fail("CONFLICT", "You have too many open requests. Wait for some to be answered.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      borrowerId: ctx.user._id,
      lenderId: tool.ownerId,
      startDate,
      endDate,
      status: "pending",
      createdAt: Date.now(),
    });
    await enqueueLoanEvent(ctx, loanId, "loan.requested");
    return loanId;
  },
});

export const approve = userMutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loadLoanForParty(ctx, loanId, ctx.user);
    requireLender(loan, ctx.user);
    assertTransition(loan.status, "approved");

    const tool = await ctx.db.get(loan.toolId);
    if (!tool || tool.isRemoved) fail("CONFLICT", "This listing has been removed.");
    if (loan.endDate < todayIso()) fail("CONFLICT", "The requested dates have already passed.");
    // Re-check at approval time: another request may have been approved meanwhile.
    if (await hasApprovedOverlap(ctx, loan.toolId, loan.startDate, loan.endDate, loan._id)) {
      fail("CONFLICT", "You've already approved another request for these dates.");
    }

    await ctx.db.patch(loanId, { status: "approved", decidedAt: Date.now() });
    await enqueueLoanEvent(ctx, loanId, "loan.approved");
    // Requests that now conflict can never be approved, so close them out.
    await declinePendingRequests(ctx, loan.toolId, {
      overlapping: { startDate: loan.startDate, endDate: loan.endDate, exceptLoanId: loanId },
    });
  },
});

export const decline = userMutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loadLoanForParty(ctx, loanId, ctx.user);
    requireLender(loan, ctx.user);
    assertTransition(loan.status, "declined");
    await ctx.db.patch(loanId, { status: "declined", decidedAt: Date.now() });
    await enqueueLoanEvent(ctx, loanId, "loan.declined");
  },
});

export const cancel = userMutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loadLoanForParty(ctx, loanId, ctx.user);
    if (loan.borrowerId !== ctx.user._id) fail("FORBIDDEN", "Only the borrower can cancel.");
    assertTransition(loan.status, "cancelled");
    await ctx.db.patch(loanId, { status: "cancelled", decidedAt: Date.now() });
    await enqueueLoanEvent(ctx, loanId, "loan.cancelled");
  },
});

/** Lender confirms the tool came back. Admins may also close a loan. */
export const markReturned = userMutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loadLoanForParty(ctx, loanId, ctx.user, { allowAdmin: true });
    if (loan.lenderId !== ctx.user._id && ctx.user.role !== "admin") {
      fail("FORBIDDEN", "Only the tool's owner can mark it returned.");
    }
    assertTransition(loan.status, "returned");
    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });
    await enqueueLoanEvent(ctx, loanId, "loan.returned");
  },
});

/** Requests the caller made as a borrower. */
export const myRequests = userQuery({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const today = requireDay(args.today);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", ctx.user._id))
      .order("desc")
      .take(LIMITS.listPageSize);
    return await Promise.all(loans.map((loan) => loanView(ctx, loan, today)));
  },
});

/** Requests on the caller's tools. */
export const incoming = userQuery({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const today = requireDay(args.today);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_lender", (q) => q.eq("lenderId", ctx.user._id))
      .order("desc")
      .take(LIMITS.listPageSize);
    return await Promise.all(loans.map((loan) => loanView(ctx, loan, today)));
  },
});
