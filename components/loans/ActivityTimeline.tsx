"use client";

import { useEffect, useState } from "react";
import type { LoanItem } from "./LoanCard";
import { cn, timeAgo } from "@/lib/utils";

const DOT = {
  delivered: "bg-emerald-500",
  sent: "bg-emerald-500",
  pending: "bg-amber-400",
  failed: "bg-red-500",
} as const;

/** "Reminder sent 2 days ago": automation activity written back by n8n / the outbox. */
export function ActivityTimeline({ items }: { items: LoanItem["activity"] }) {
  // Re-render every minute so relative times stay fresh.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  if (items.length === 0) return null;
  return (
    <ul className="mt-3 space-y-1 border-t border-stone-100 pt-3" aria-label="Automation activity">
      {items.map((item, i) => (
        <li key={i} className="flex items-center gap-2 text-xs text-stone-500">
          <span className={cn("size-1.5 shrink-0 rounded-full", DOT[item.status])} />
          <span>
            {item.label}
            {item.status === "pending" && <span className="text-amber-700"> · sending…</span>}
            {item.status === "failed" && item.kind === "notification" && (
              <span className="text-red-700"> · delivery failed</span>
            )}
          </span>
          <span className="ml-auto whitespace-nowrap">{timeAgo(item.at, now)}</span>
        </li>
      ))}
    </ul>
  );
}
