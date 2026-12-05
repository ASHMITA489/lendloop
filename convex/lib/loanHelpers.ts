import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { loanActivity } from "./activity";
import { firstName } from "./auth";
import { LIMITS } from "./constants";
import { rangesOverlap } from "./dates";
import { enqueueLoanEvent } from "./outbox";

export async function approvedLoansForTool(ctx: QueryCtx, toolId: Id<"tools">) {
  return await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .take(LIMITS.approvedLoansScanLimit);
}

/** Bounded: loans.request refuses new requests once a tool has this many pending. */
export async function pendingLoansForTool(ctx: QueryCtx, toolId: Id<"tools">) {
  return await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "pending"))
    .take(LIMITS.maxPendingRequestsPerTool);
}

/**
 * Availability is derived, never stored: a tool is "on loan" while an approved
 * loan has started and not been returned (this includes overdue loans).
 * `today` is passed in (see requireDay) so query results stay cache-correct.
 */
export async function toolAvailability(ctx: QueryCtx, toolId: Id<"tools">, today: string) {
  const approved = await approvedLoansForTool(ctx, toolId);
  const onLoan = approved.some((l) => l.startDate <= today);
  const upcoming = approved
    .filter((l) => l.startDate > today)
    .map((l) => ({ startDate: l.startDate, endDate: l.endDate }))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  return { status: onLoan ? ("on_loan" as const) : ("available" as const), upcoming };
}

export async function hasApprovedOverlap(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  startDate: string,
  endDate: string,
  ignoreLoanId?: Id<"loans">,
) {
  const approved = await approvedLoansForTool(ctx, toolId);
  return approved.some(
    (l) => l._id !== ignoreLoanId && rangesOverlap(l.startDate, l.endDate, startDate, endDate),
  );
}

/** Declines pending requests on a tool (optionally only those overlapping a range). */
export async function declinePendingRequests(
  ctx: MutationCtx,
  toolId: Id<"tools">,
  opts: { overlapping?: { startDate: string; endDate: string; exceptLoanId: Id<"loans"> } } = {},
) {
  const pending = await pendingLoansForTool(ctx, toolId);
  const now = Date.now();
  for (const loan of pending) {
    if (opts.overlapping) {
      const { startDate, endDate, exceptLoanId } = opts.overlapping;
      if (loan._id === exceptLoanId) continue;
      if (!rangesOverlap(loan.startDate, loan.endDate, startDate, endDate)) continue;
    }
    await ctx.db.patch(loan._id, { status: "declined", decidedAt: now });
    await enqueueLoanEvent(ctx, loan._id, "loan.declined");
  }
}

/** Shape returned to the UI for a loan. Only first names cross user boundaries. */
export async function loanView(ctx: QueryCtx, loan: Doc<"loans">, today: string) {
  const [tool, borrower, lender] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(loan.borrowerId),
    ctx.db.get(loan.lenderId),
  ]);
  return {
    _id: loan._id,
    toolId: loan.toolId,
    toolName: tool?.name ?? "Removed tool",
    toolCategory: tool?.category,
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    isOverdue: loan.status === "approved" && loan.endDate < today,
    createdAt: loan.createdAt,
    decidedAt: loan.decidedAt,
    returnedAt: loan.returnedAt,
    borrowerName: firstName(borrower),
    lenderName: firstName(lender),
    lenderIsTrusted: lender?.isTrustedLender ?? false,
    activity: await loanActivity(ctx, loan._id),
  };
}
