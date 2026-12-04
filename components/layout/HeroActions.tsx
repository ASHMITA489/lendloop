"use client";

import { SignInButton } from "@clerk/nextjs";
import { useConvexAuth } from "convex/react";
import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";

export function HeroActions() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  if (isLoading) return <div className="h-10" />;
  if (isAuthenticated) {
    return (
      <div className="flex flex-wrap gap-3">
        <Link href="/tools" className={buttonClasses("primary")}>
          Browse tools
        </Link>
        <Link href="/me/listings" className={buttonClasses("secondary")}>
          Lend a tool
        </Link>
      </div>
    );
  }
  return (
    <SignInButton mode="modal">
      <button className={buttonClasses("primary")}>Sign in to lend or borrow</button>
    </SignInButton>
  );
}
