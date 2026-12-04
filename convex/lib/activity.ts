// Builds the per-loan automation activity feed ("Reminder sent 2 days ago").
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { LoanEventType } from "./constants";

export type ActivityItem = {
  at: number;
  kind: "notification" | "reminder";
  status: "pending" | "delivered" | "failed" | "sent";
  label: string;
};

const EVENT_LABELS: Record<LoanEventType, string> = {
  "loan.requested": "Lender notified of request",
  "loan.approved": "Borrower notified of approval",
  "loan.declined": "Borrower notified of decline",
  "loan.cancelled": "Lender notified of cancellation",
  "loan.returned": "Borrower notified of return",
};

export async function loanActivity(
  ctx: QueryCtx,
  loanId: Id<"loans">,
  limit = 6,
): Promise<ActivityItem[]> {
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .order("desc")
    .take(limit);
  const reminders = await ctx.db
    .query("reminders")
    .withIndex("by_loan_date", (q) => q.eq("loanId", loanId))
    .order("desc")
    .take(limit);

  const items: ActivityItem[] = [
    ...events.map((e) => ({
      at: e.deliveredAt ?? e.createdAt,
      kind: "notification" as const,
      status: e.status,
      label: EVENT_LABELS[e.type],
    })),
    ...reminders.map((r) => ({
      at: r.createdAt,
      kind: "reminder" as const,
      status: r.status,
      label: r.status === "sent" ? "Overdue reminder sent" : "Overdue reminder failed",
    })),
  ];
  return items.sort((a, b) => b.at - a.at).slice(0, limit);
}
