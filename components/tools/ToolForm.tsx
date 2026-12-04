"use client";

import { useMutation } from "convex/react";
import { useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  CATEGORIES,
  CATEGORY_LABELS,
  CONDITIONS,
  LIMITS,
  type Category,
  type Condition,
} from "@/convex/lib/constants";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { useRun } from "@/lib/hooks";

export type ToolDraft = {
  _id?: Id<"tools">;
  name: string;
  category: Category;
  condition: Condition;
  description: string;
};

const EMPTY: ToolDraft = { name: "", category: "power_tools", condition: "good", description: "" };

/** Create (no `initial`) or edit (with `initial._id`) a listing. */
export function ToolFormDialog({
  open,
  onClose,
  initial,
}: {
  open: boolean;
  onClose: () => void;
  initial?: ToolDraft;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initial?._id ? "Edit listing" : "List a tool"}
      description="Neighbors will see the name, category, condition and description, plus your first name."
    >
      {/* Remount the form for each open so it starts from fresh values. */}
      {open && <ToolForm initial={initial ?? EMPTY} onDone={onClose} />}
    </Dialog>
  );
}

function ToolForm({ initial, onDone }: { initial: ToolDraft; onDone: () => void }) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const { run, pending } = useRun();
  const [draft, setDraft] = useState<ToolDraft>(initial);
  const set = <K extends keyof ToolDraft>(key: K, value: ToolDraft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const fields = {
      name: draft.name,
      category: draft.category,
      condition: draft.condition,
      description: draft.description,
    };
    const ok = draft._id
      ? await run("save", () => update({ toolId: draft._id!, ...fields }), "Listing updated")
      : await run("save", () => create(fields), "Tool listed");
    if (ok) onDone();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Field label="Name" htmlFor="name">
        <Input
          id="name"
          required
          minLength={2}
          maxLength={LIMITS.toolName}
          placeholder="e.g. Cordless drill"
          value={draft.name}
          onChange={(e) => set("name", e.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Category" htmlFor="category">
          <Select
            id="category"
            value={draft.category}
            onChange={(e) => set("category", e.target.value as Category)}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Condition" htmlFor="condition">
          <Select
            id="condition"
            value={draft.condition}
            onChange={(e) => set("condition", e.target.value as Condition)}
          >
            {CONDITIONS.map((c) => (
              <option key={c} value={c} className="capitalize">
                {c[0].toUpperCase() + c.slice(1)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field
        label="Short description"
        htmlFor="description"
        hint={`${draft.description.length}/${LIMITS.description}. Don't include your address or phone number.`}
      >
        <Textarea
          id="description"
          maxLength={LIMITS.description}
          placeholder="What's included, any quirks…"
          value={draft.description}
          onChange={(e) => set("description", e.target.value)}
        />
      </Field>
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={pending === "save"}>
          {draft._id ? "Save changes" : "List tool"}
        </Button>
      </div>
    </form>
  );
}
