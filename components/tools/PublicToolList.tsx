"use client";

import { useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Category } from "@/convex/lib/constants";
import { CATEGORY_LABELS } from "@/convex/lib/constants";
import { EmptyState, Spinner } from "@/components/ui/states";
import { useToday } from "@/lib/hooks";
import { CategoryFilter } from "./CategoryFilter";

/** Read-only, anonymous list. The query returns only name + category by design. */
export function PublicToolList() {
  const tools = useQuery(api.tools.listPublic, { today: useToday() });
  const [category, setCategory] = useState<Category | undefined>();

  if (tools === undefined) return <Spinner label="Loading tools…" />;
  if (tools.length === 0) {
    return (
      <EmptyState title="No tools available right now">
        Sign in and be the first to lend something.
      </EmptyState>
    );
  }

  const visible = category ? tools.filter((t) => t.category === category) : tools;
  const present = new Set(tools.map((t) => t.category));

  return (
    <div className="space-y-4">
      <CategoryFilter value={category} onChange={setCategory} only={present} />
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((tool) => (
          <li
            key={tool._id}
            className="flex items-center justify-between gap-3 rounded-xl bg-white px-4 py-3 shadow-sm ring-1 ring-stone-200"
          >
            <span className="font-medium text-stone-900">{tool.name}</span>
            <span className="text-xs text-stone-500">{CATEGORY_LABELS[tool.category]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
