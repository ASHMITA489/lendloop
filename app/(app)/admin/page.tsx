"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { LOAN_STATUSES, type LoanStatus } from "@/convex/lib/constants";
import { LoanCard } from "@/components/loans/LoanCard";
import { TrustedBadge } from "@/components/loans/StatusBadge";
import { useMe } from "@/components/providers/CurrentUserProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { EmptyState, PageHeader, Section, Spinner } from "@/components/ui/states";
import { useRun, useToday } from "@/lib/hooks";
import { cn, timeAgo } from "@/lib/utils";

const TABS = ["Automation", "Loans", "Members"] as const;
type Tab = (typeof TABS)[number];

export default function AdminPage() {
  const me = useMe();
  const [tab, setTab] = useState<Tab>("Automation");

  // UI guard only. The queries below are adminQuery and reject non-admins server-side.
  if (me.role !== "admin") {
    return <EmptyState title="Admins only">You don&apos;t have access to this page.</EmptyState>;
  }

  return (
    <>
      <PageHeader title="Admin" description="Moderate listings, review loans and watch the automations." />
      <div className="mb-6 inline-flex rounded-lg bg-stone-100 p-1" role="tablist">
        {TABS.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm",
              tab === t ? "bg-white font-medium shadow-sm" : "text-stone-600",
            )}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Automation" && <AutomationTab />}
      {tab === "Loans" && <LoansTab />}
      {tab === "Members" && <MembersTab />}
    </>
  );
}

function AutomationTab() {
  const health = useQuery(api.admin.automationHealth);
  const retry = useMutation(api.admin.retryEvent);
  const { run, pending } = useRun();
  if (!health) return <Spinner />;

  return (
    <>
      <div className="mb-8 grid gap-3 sm:grid-cols-3">
        <Stat label="Queued notifications" value={health.pendingCount} />
        <Stat label="Failed deliveries" value={health.failedEvents.length} alert />
        <Stat label="Workflow errors (n8n)" value={health.workflowErrors.length} alert />
      </div>

      <Section title="Failed webhook deliveries" count={health.failedEvents.length}>
        {health.failedEvents.length === 0 ? (
          <p className="text-sm text-stone-500">No failed deliveries.</p>
        ) : (
          <ul className="divide-y divide-stone-100 rounded-xl bg-white ring-1 ring-stone-200">
            {health.failedEvents.map((e) => (
              <li key={e._id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div>
                  <p className="font-medium text-stone-900">
                    {e.type} <span className="text-stone-400">· {e.attempts} attempts</span>
                  </p>
                  <p className="font-mono text-xs text-red-700">{e.lastError}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-stone-500">{timeAgo(e.createdAt)}</span>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={pending === e._id}
                    onClick={() => run(e._id, () => retry({ eventId: e._id }), "Re-queued")}
                  >
                    Retry
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="n8n workflow errors" count={health.workflowErrors.length}>
        {health.workflowErrors.length === 0 ? (
          <p className="text-sm text-stone-500">No workflow errors reported.</p>
        ) : (
          <ul className="divide-y divide-stone-100 rounded-xl bg-white ring-1 ring-stone-200">
            {health.workflowErrors.map((e) => (
              <li key={e._id} className="p-4 text-sm">
                <p className="font-medium text-stone-900">
                  {e.workflow}
                  {e.node && <span className="text-stone-400"> · node “{e.node}”</span>}
                  <span className="float-right text-xs font-normal text-stone-500">{timeAgo(e.createdAt)}</span>
                </p>
                <p className="font-mono text-xs text-red-700">{e.message}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

function Stat({ label, value, alert }: { label: string; value: number; alert?: boolean }) {
  return (
    <div className="rounded-xl bg-white p-4 ring-1 ring-stone-200">
      <p className="text-xs text-stone-500">{label}</p>
      <p className={cn("mt-1 text-2xl font-semibold", alert && value > 0 ? "text-red-600" : "text-stone-900")}>
        {value}
      </p>
    </div>
  );
}

function LoansTab() {
  const [status, setStatus] = useState<LoanStatus | "">("");
  const today = useToday();
  const loans = useQuery(api.admin.allLoans, status ? { status, today } : { today });
  const markReturned = useMutation(api.loans.markReturned);
  const { run, pending } = useRun();

  return (
    <>
      <div className="mb-4 w-48">
        <Select
          aria-label="Filter by status"
          value={status}
          onChange={(e) => setStatus(e.target.value as LoanStatus | "")}
        >
          <option value="">All statuses</option>
          {LOAN_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s[0].toUpperCase() + s.slice(1)}
            </option>
          ))}
        </Select>
      </div>
      {loans === undefined ? (
        <Spinner />
      ) : loans.length === 0 ? (
        <EmptyState title="No loans" />
      ) : (
        <div className="space-y-3">
          {loans.map((l) => (
            <LoanCard
              key={l._id}
              loan={l}
              perspective="admin"
              actions={
                l.status === "approved" && (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={pending === l._id}
                    onClick={() => run(l._id, () => markReturned({ loanId: l._id }), "Marked as returned")}
                  >
                    Mark returned
                  </Button>
                )
              }
            />
          ))}
        </div>
      )}
    </>
  );
}

function MembersTab() {
  const users = useQuery(api.admin.listUsers);
  const setTrusted = useMutation(api.admin.setTrustedLender);
  const { run, pending } = useRun();
  if (!users) return <Spinner />;

  return (
    <ul className="divide-y divide-stone-100 rounded-xl bg-white ring-1 ring-stone-200">
      {users.map((u) => (
        <li key={u._id} className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <p className="flex flex-wrap items-center gap-2 font-medium text-stone-900">
              {u.name}
              {u.role === "admin" && <Badge tone="blue">Admin</Badge>}
              {u.isTrustedLender && <TrustedBadge />}
            </p>
            <p className="text-sm text-stone-500">{u.email}</p>
          </div>
          <Button
            size="sm"
            variant={u.isTrustedLender ? "secondary" : "primary"}
            loading={pending === u._id}
            onClick={() =>
              run(
                u._id,
                () => setTrusted({ userId: u._id, trusted: !u.isTrustedLender }),
                u.isTrustedLender ? "Trusted Lender removed" : "Marked as Trusted Lender",
              )
            }
          >
            {u.isTrustedLender ? "Remove trusted" : "Mark trusted"}
          </Button>
        </li>
      ))}
    </ul>
  );
}
