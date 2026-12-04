"use client";

import { CATEGORIES, CATEGORY_LABELS, type Category } from "@/convex/lib/constants";
import { cn } from "@/lib/utils";

export function CategoryFilter({
  value,
  onChange,
  only,
}: {
  value: Category | undefined;
  onChange: (value: Category | undefined) => void;
  /** Limit chips to categories that actually have tools. */
  only?: Set<Category>;
}) {
  const options = only ? CATEGORIES.filter((c) => only.has(c)) : CATEGORIES;
  const chip = (active: boolean) =>
    cn(
      "rounded-full px-3 py-1 text-sm ring-1 transition-colors",
      active
        ? "bg-stone-900 text-white ring-stone-900"
        : "bg-white text-stone-700 ring-stone-300 hover:bg-stone-100",
    );

  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by category">
      <button type="button" className={chip(!value)} aria-pressed={!value} onClick={() => onChange(undefined)}>
        All
      </button>
      {options.map((c) => (
        <button
          key={c}
          type="button"
          className={chip(value === c)}
          aria-pressed={value === c}
          onClick={() => onChange(value === c ? undefined : c)}
        >
          {CATEGORY_LABELS[c]}
        </button>
      ))}
    </div>
  );
}
