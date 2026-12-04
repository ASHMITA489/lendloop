import type { FunctionReturnType } from "convex/server";
import type { ReactNode } from "react";
import type { api } from "@/convex/_generated/api";
import { CATEGORY_LABELS } from "@/convex/lib/constants";
import { formatRange } from "@/lib/utils";
import { ActivityTimeline } from "./ActivityTimeline";
import { LoanStatusBadge, TrustedBadge } from "./StatusBadge";

export type LoanItem = FunctionReturnType<typeof api.loans.myRequests>[number];

export function LoanCard({
  loan,
  perspective,
  actions,
}: {
  loan: LoanItem;
  /** Whose view this is; decides which counterpart name is shown. */
  perspective: "borrower" | "lender" | "admin";
  actions?: ReactNode;
}) {
  const who =
    perspective === "borrower"
      ? `From ${loan.lenderName}`
      : perspective === "lender"
        ? `Requested by ${loan.borrowerName}`
        : `${loan.borrowerName} borrowing from ${loan.lenderName}`;

  return (
    <article className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-stone-900">{loan.toolName}</h3>
            <LoanStatusBadge status={loan.status} isOverdue={loan.isOverdue} />
          </div>
          <p className="mt-1 text-sm text-stone-600">
            {formatRange(loan.startDate, loan.endDate)}
            {loan.toolCategory && (
              <span className="text-stone-400"> · {CATEGORY_LABELS[loan.toolCategory]}</span>
            )}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-stone-500">
            {who}
            {perspective === "borrower" && loan.lenderIsTrusted && <TrustedBadge />}
          </p>
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      <ActivityTimeline items={loan.activity} />
    </article>
  );
}

/** Splits loans into the three buckets every loan page shows. */
export function groupLoans(loans: LoanItem[]) {
  return {
    pending: loans.filter((l) => l.status === "pending"),
    active: loans.filter((l) => l.status === "approved"),
    past: loans.filter((l) => !["pending", "approved"].includes(l.status)),
  };
}
