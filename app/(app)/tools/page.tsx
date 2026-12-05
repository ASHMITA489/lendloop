"use client";

import { useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Category } from "@/convex/lib/constants";
import { useMe } from "@/components/providers/CurrentUserProvider";
import { CategoryFilter } from "@/components/tools/CategoryFilter";
import { ToolCard } from "@/components/tools/ToolCard";
import { buttonClasses } from "@/components/ui/button";
import { useToday } from "@/lib/hooks";
import { EmptyState, PageHeader, Spinner } from "@/components/ui/states";

export default function ToolsPage() {
  const me = useMe();
  const [category, setCategory] = useState<Category | undefined>();
  const [availableOnly, setAvailableOnly] = useState(false);
  const tools = useQuery(api.tools.list, { category, today: useToday() });

  const visible = tools?.filter((t) => !availableOnly || t.status === "available");

  return (
    <>
      <PageHeader
        title="Browse tools"
        description="Everything your neighbors are willing to lend."
        action={
          <Link href="/me/listings?new=1" className={buttonClasses("primary")}>
            List a tool
          </Link>
        }
      />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <CategoryFilter value={category} onChange={setCategory} />
        <label className="flex items-center gap-2 text-sm text-stone-700">
          <input
            type="checkbox"
            className="size-4 accent-brand-700"
            checked={availableOnly}
            onChange={(e) => setAvailableOnly(e.target.checked)}
          />
          Available now only
        </label>
      </div>

      {visible === undefined ? (
        <Spinner label="Loading tools…" />
      ) : visible.length === 0 ? (
        <EmptyState title="No tools match">
          {category || availableOnly ? "Try a different filter." : "Nobody has listed anything yet."}
        </EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((tool) => (
            <ToolCard key={tool._id} tool={tool} isAdmin={me.role === "admin"} />
          ))}
        </div>
      )}
    </>
  );
}
