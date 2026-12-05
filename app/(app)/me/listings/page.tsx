"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { api } from "@/convex/_generated/api";
import { CATEGORY_LABELS } from "@/convex/lib/constants";
import { ToolFormDialog, type ToolDraft } from "@/components/tools/ToolForm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { EmptyState, PageHeader, Spinner } from "@/components/ui/states";
import { useRun, useToday } from "@/lib/hooks";

type Listing = FunctionReturnType<typeof api.tools.myListings>[number];

export default function MyListingsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <MyListings />
    </Suspense>
  );
}

function MyListings() {
  const listings = useQuery(api.tools.myListings, { today: useToday() });
  const router = useRouter();
  const params = useSearchParams();
  const [editing, setEditing] = useState<ToolDraft | null>(null);
  const creating = params.get("new") === "1";

  const active = listings?.filter((l) => !l.isRemoved) ?? [];
  const removed = listings?.filter((l) => l.isRemoved) ?? [];

  return (
    <>
      <PageHeader
        title="My listings"
        description="Tools you're lending to the neighborhood."
        action={<Button onClick={() => router.replace("/me/listings?new=1")}>List a tool</Button>}
      />

      {listings === undefined ? (
        <Spinner />
      ) : active.length === 0 ? (
        <EmptyState
          title="You haven't listed anything yet"
          action={<Button onClick={() => router.replace("/me/listings?new=1")}>List your first tool</Button>}
        >
          Got a ladder, a tent or a pasta machine you rarely use? Share it.
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {active.map((l) => (
            <ListingRow key={l._id} listing={l} onEdit={() => setEditing(l)} />
          ))}
        </ul>
      )}

      {removed.length > 0 && (
        <details className="mt-8 text-sm text-stone-600">
          <summary className="cursor-pointer">Removed listings ({removed.length})</summary>
          <ul className="mt-3 space-y-1">
            {removed.map((l) => (
              <li key={l._id}>
                {l.name}
                {l.removedByAdmin && <span className="text-stone-400"> · removed by an admin</span>}
              </li>
            ))}
          </ul>
        </details>
      )}

      <ToolFormDialog open={creating} onClose={() => router.replace("/me/listings")} />
      <ToolFormDialog open={editing !== null} onClose={() => setEditing(null)} initial={editing ?? undefined} />
    </>
  );
}

function ListingRow({ listing, onEdit }: { listing: Listing; onEdit: () => void }) {
  const remove = useMutation(api.tools.remove);
  const { run } = useRun();

  return (
    <li className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-stone-900">{listing.name}</h3>
          {listing.status === "available" ? (
            <Badge tone="green">Available</Badge>
          ) : (
            <Badge tone="amber">On loan</Badge>
          )}
          {listing.pendingRequests > 0 && (
            <Badge tone="blue">
              {listing.pendingRequests} pending request{listing.pendingRequests > 1 ? "s" : ""}
            </Badge>
          )}
        </div>
        <p className="mt-1 text-sm text-stone-500">
          {CATEGORY_LABELS[listing.category]} · <span className="capitalize">{listing.condition}</span>
        </p>
      </div>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={onEdit}>
          Edit
        </Button>
        <ConfirmButton
          size="sm"
          variant="danger"
          title={`Delete “${listing.name}”?`}
          description="Pending requests will be declined and borrowers notified. You can't delete a tool that's currently lent out."
          confirmLabel="Delete"
          onConfirm={() => run("delete", () => remove({ toolId: listing._id }), "Listing deleted")}
        >
          Delete
        </ConfirmButton>
      </div>
    </li>
  );
}
