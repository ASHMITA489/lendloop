"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { LoanCard, groupLoans, type LoanItem } from "@/components/loans/LoanCard";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Section, Spinner } from "@/components/ui/states";
import { useRun, useToday } from "@/lib/hooks";

export default function IncomingPage() {
  const loans = useQuery(api.loans.incoming, { today: useToday() });

  return (
    <>
      <PageHeader title="Incoming requests" description="Neighbors asking to borrow your tools." />
      {loans === undefined ? (
        <Spinner />
      ) : loans.length === 0 ? (
        <EmptyState title="No requests yet">
          When someone asks to borrow one of your tools, it shows up here.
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
      <Section title="Needs your answer" count={pending.length}>
        {pending.length === 0 ? (
          <p className="text-sm text-stone-500">You&apos;re all caught up.</p>
        ) : (
          <div className="space-y-3">
            {pending.map((l) => (
              <LoanCard key={l._id} loan={l} perspective="lender" actions={<DecisionButtons loan={l} />} />
            ))}
          </div>
        )}
      </Section>
      {active.length > 0 && (
        <Section title="Lent out" count={active.length}>
          <div className="space-y-3">
            {active.map((l) => (
              <LoanCard key={l._id} loan={l} perspective="lender" actions={<ReturnedButton loan={l} />} />
            ))}
          </div>
        </Section>
      )}
      {past.length > 0 && (
        <Section title="History" count={past.length}>
          <div className="space-y-3">
            {past.map((l) => (
              <LoanCard key={l._id} loan={l} perspective="lender" />
            ))}
          </div>
        </Section>
      )}
    </>
  );
}

function DecisionButtons({ loan }: { loan: LoanItem }) {
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const { run, pending } = useRun();
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        loading={pending === "decline"}
        disabled={pending !== null}
        onClick={() => run("decline", () => decline({ loanId: loan._id }), "Request declined")}
      >
        Decline
      </Button>
      <Button
        size="sm"
        loading={pending === "approve"}
        disabled={pending !== null}
        onClick={() =>
          run("approve", () => approve({ loanId: loan._id }), `Approved, ${loan.borrowerName} has been notified`)
        }
      >
        Approve
      </Button>
    </>
  );
}

function ReturnedButton({ loan }: { loan: LoanItem }) {
  const markReturned = useMutation(api.loans.markReturned);
  const { run, pending } = useRun();
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={pending === "return"}
      onClick={() => run("return", () => markReturned({ loanId: loan._id }), "Marked as returned")}
    >
      Mark returned
    </Button>
  );
}
