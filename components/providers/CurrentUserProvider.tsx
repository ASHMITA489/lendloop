"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import { EmptyState, Spinner } from "@/components/ui/states";
import { errorMessage } from "@/lib/utils";

export type Me = NonNullable<FunctionReturnType<typeof api.users.me>>;

const CurrentUserContext = createContext<Me | null>(null);

/**
 * Syncs the signed-in Clerk user into Convex once per session, then provides
 * the profile (incl. role) to the app. The role here is for showing/hiding UI
 * only; every permission is re-checked inside Convex.
 */
export function CurrentUserProvider({ children }: { children: ReactNode }) {
  const me = useQuery(api.users.me);
  const ensure = useMutation(api.users.ensureCurrentUser);
  const [error, setError] = useState<string | null>(null);
  const synced = useRef(false);

  useEffect(() => {
    if (synced.current) return;
    synced.current = true;
    ensure({}).catch((e) => setError(errorMessage(e)));
  }, [ensure]);

  if (error) {
    return (
      <div className="mx-auto max-w-lg py-16">
        <EmptyState title="We couldn't set up your account">{error}</EmptyState>
      </div>
    );
  }
  if (!me) return <Spinner label="Setting up your account…" />;
  return <CurrentUserContext.Provider value={me}>{children}</CurrentUserContext.Provider>;
}

export function useMe(): Me {
  const me = useContext(CurrentUserContext);
  if (!me) throw new Error("useMe must be used inside <CurrentUserProvider>");
  return me;
}
