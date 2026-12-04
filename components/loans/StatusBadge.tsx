import { Badge, type BadgeTone } from "@/components/ui/badge";
import type { LoanStatus } from "@/convex/lib/constants";

const STATUS: Record<LoanStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: "Pending", tone: "amber" },
  approved: { label: "Approved", tone: "green" },
  declined: { label: "Declined", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  returned: { label: "Returned", tone: "blue" },
};

export function LoanStatusBadge({ status, isOverdue }: { status: LoanStatus; isOverdue?: boolean }) {
  if (isOverdue) return <Badge tone="red">Overdue</Badge>;
  const { label, tone } = STATUS[status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function TrustedBadge() {
  return (
    <Badge tone="violet" className="whitespace-nowrap">
      ✓ Trusted lender
    </Badge>
  );
}
