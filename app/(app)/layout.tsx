"use client";

import { SignInButton } from "@clerk/nextjs";
import { Authenticated, AuthLoading, Unauthenticated } from "convex/react";
import type { ReactNode } from "react";
import { CurrentUserProvider } from "@/components/providers/CurrentUserProvider";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState, Spinner } from "@/components/ui/states";

/**
 * Signed-in area. proxy.ts already redirects anonymous visitors; this is the
 * client-side equivalent while the Convex auth handshake completes.
 * Authorization itself is enforced in Convex, not here.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <AuthLoading>
        <Spinner />
      </AuthLoading>
      <Unauthenticated>
        <EmptyState
          title="Sign in to continue"
          action={
            <SignInButton mode="modal">
              <button className={buttonClasses("primary")}>Sign in to lend or borrow</button>
            </SignInButton>
          }
        />
      </Unauthenticated>
      <Authenticated>
        <CurrentUserProvider>{children}</CurrentUserProvider>
      </Authenticated>
    </div>
  );
}
