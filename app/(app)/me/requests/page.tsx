"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { api } from "@/convex/_generated/api";
import { LoanCard, groupLoans, type LoanItem } from "@/components/loans/LoanCard";
import { buttonClasses } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { EmptyState, PageHeader, Section, Spinner } from "@/components/ui/states";
import { useRun, useToday } from "@/lib/hooks";

export default function MyRequestsPage() {
  const loans = useQuery(api.loans.myRequests, { today: useToday() });

  return (
    <>
      <PageHeader title="My requests" description="Things you've asked to borrow." />
      {loans === undefined ? (
        <Spinner />
      ) : loans.length === 0 ? (
        <EmptyState
          title="No requests yet"
          action={
            <Link href="/tools" className={buttonClasses("primary")}>
              Browse tools
            </Link>
          }
        >
          Find something you need and send the owner a request.
        </EmptyState>
      ) : (
        <Groups loans={loans} />
      )}
    </>
  );
}

function Groups({ loans }: { loans: LoanItem[] }) {
  const { pending, active, past } = groupLoans(loans);
  return (
    <>
      {active.length > 0 && (
        <Section title="Borrowing now" count={active.length}>
          <div className="space-y-3">
            {active.map((l) => (
              <LoanCard key={l._id} loan={l} perspective="borrower" />
            ))}
          </div>
        </Section>
      )}
      {pending.length > 0 && (
        <Section title="Waiting for approval" count={pending.length}>
          <div className="space-y-3">
            {pending.map((l) => (
              <LoanCard key={l._id} loan={l} perspective="borrower" actions={<CancelButton loan={l} />} />
            ))}
          </div>
        </Section>
      )}
      {past.length > 0 && (
        <Section title="History" count={past.length}>
          <div className="space-y-3">
            {past.map((l) => (
              <LoanCard key={l._id} loan={l} perspective="borrower" />
            ))}
          </div>
        </Section>
      )}
    </>
  );
}

function CancelButton({ loan }: { loan: LoanItem }) {
  const cancel = useMutation(api.loans.cancel);
  const { run } = useRun();
  return (
    <ConfirmButton
      size="sm"
      variant="secondary"
      title="Cancel this request?"
      description={`${loan.lenderName} will be notified.`}
      confirmLabel="Cancel request"
      onConfirm={() => run("cancel", () => cancel({ loanId: loan._id }), "Request cancelled")}
    >
      Cancel
    </ConfirmButton>
  );
}
