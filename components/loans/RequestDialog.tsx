"use client";

import { useMutation } from "convex/react";
import { useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { LIMITS } from "@/convex/lib/constants";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { useRun } from "@/lib/hooks";
import { formatRange, todayIso } from "@/lib/utils";

export function RequestDialog({
  tool,
  open,
  onClose,
}: {
  tool: {
    _id: Id<"tools">;
    name: string;
    ownerName: string;
    upcoming: { startDate: string; endDate: string }[];
  };
  open: boolean;
  onClose: () => void;
}) {
  const request = useMutation(api.loans.request);
  const { run, pending } = useRun();
  const today = todayIso();
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const ok = await run(
      "request",
      () => request({ toolId: tool._id, startDate, endDate }),
      `Request sent to ${tool.ownerName}`,
    );
    if (ok) onClose();
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Borrow “${tool.name}”`}
      description={`${tool.ownerName} will get a notification and can approve or decline.`}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="From" htmlFor="startDate">
            <Input
              id="startDate"
              type="date"
              required
              min={today}
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (e.target.value > endDate) setEndDate(e.target.value);
              }}
            />
          </Field>
          <Field label="Until" htmlFor="endDate">
            <Input
              id="endDate"
              type="date"
              required
              min={startDate}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </Field>
        </div>
        <p className="text-xs text-stone-500">Loans can last up to {LIMITS.maxLoanDays} days.</p>
        {tool.upcoming.length > 0 && (
          <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Already booked: {tool.upcoming.map((b) => formatRange(b.startDate, b.endDate)).join(", ")}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={pending === "request"}>
            Send request
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
