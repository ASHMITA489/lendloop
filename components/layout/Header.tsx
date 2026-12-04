"use client";

import { SignInButton, UserButton } from "@clerk/nextjs";
import { useConvexAuth, useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { buttonClasses } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/tools", label: "Browse" },
  { href: "/me/listings", label: "My listings" },
  { href: "/me/requests", label: "My requests" },
  { href: "/me/incoming", label: "Incoming" },
];

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight text-stone-900">
      <span className="grid size-7 place-items-center rounded-lg bg-brand-700 text-sm text-white">
        ↻
      </span>
      LendLoop
    </Link>
  );
}

/** Static shell shown while the auth-aware header streams in. */
export function HeaderFallback() {
  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center px-4">
        <Logo />
      </div>
    </header>
  );
}

export function Header() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const pathname = usePathname();
  const links = me?.role === "admin" ? [...NAV, { href: "/admin", label: "Admin" }] : NAV;

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4">
        <Logo />
        {isAuthenticated && (
          <nav className="-mx-1 flex flex-1 gap-1 overflow-x-auto" aria-label="Main">
            {links.map((link) => {
              const active = pathname.startsWith(link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap transition-colors",
                    active
                      ? "bg-stone-100 font-medium text-stone-900"
                      : "text-stone-600 hover:text-stone-900",
                  )}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-3">
          {isLoading ? null : isAuthenticated ? (
            <UserButton />
          ) : (
            <SignInButton mode="modal">
              <button className={buttonClasses("primary", "sm")}>Sign in</button>
            </SignInButton>
          )}
        </div>
      </div>
    </header>
  );
}
