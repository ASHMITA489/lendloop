"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { CATEGORY_LABELS } from "@/convex/lib/constants";
import { TrustedBadge } from "@/components/loans/StatusBadge";
import { RequestDialog } from "@/components/loans/RequestDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { useRun } from "@/lib/hooks";
import { formatRange } from "@/lib/utils";

export type ToolListItem = FunctionReturnType<typeof api.tools.list>[number];

export function ToolCard({ tool, isAdmin }: { tool: ToolListItem; isAdmin: boolean }) {
  const [requesting, setRequesting] = useState(false);
  const removeListing = useMutation(api.admin.removeListing);
  const { run } = useRun();
  const next = tool.upcoming[0];

  return (
    <article className="flex flex-col rounded-xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-stone-500">{CATEGORY_LABELS[tool.category]}</p>
          <h3 className="mt-0.5 font-semibold text-stone-900">{tool.name}</h3>
        </div>
        {tool.status === "available" ? (
          <Badge tone="green">Available</Badge>
        ) : (
          <Badge tone="amber">On loan</Badge>
        )}
      </div>

      {tool.description && (
        <p className="mt-2 line-clamp-3 text-sm text-stone-600">{tool.description}</p>
      )}

      <dl className="mt-3 space-y-1 text-xs text-stone-500">
        <div className="flex flex-wrap items-center gap-2">
          <dt className="sr-only">Lender</dt>
          <dd>Lent by {tool.isMine ? "you" : tool.ownerName}</dd>
          {tool.ownerIsTrusted && <TrustedBadge />}
        </div>
        <div>
          <dt className="sr-only">Condition</dt>
          <dd className="capitalize">Condition: {tool.condition}</dd>
        </div>
        {next && (
          <div>
            <dt className="sr-only">Next booking</dt>
            <dd>Booked {formatRange(next.startDate, next.endDate)}</dd>
          </div>
        )}
      </dl>

      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        {tool.isMine ? (
          <span className="text-sm text-stone-500">This is your listing</span>
        ) : (
          <Button size="sm" onClick={() => setRequesting(true)}>
            Request to borrow
          </Button>
        )}
        {isAdmin && (
          <ConfirmButton
            size="sm"
            variant="danger"
            title={`Remove “${tool.name}”?`}
            description="The listing is hidden for everyone and open requests are declined. Active loans continue until returned."
            confirmLabel="Remove listing"
            onConfirm={() =>
              run("remove", () => removeListing({ toolId: tool._id }), "Listing removed")
            }
          >
            Remove
          </ConfirmButton>
        )}
      </div>

      {!tool.isMine && (
        <RequestDialog tool={tool} open={requesting} onClose={() => setRequesting(false)} />
      )}
    </article>
  );
}
