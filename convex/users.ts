import { mutation, query } from "./_generated/server";
import { getCurrentUser } from "./lib/auth";
import { fail } from "./lib/errors";

function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Creates or refreshes the caller's `users` row from their verified Clerk token.
 * Called by the client right after sign-in. New users always get role "user";
 * the only automatic promotion is a verified email listed in ADMIN_EMAILS
 * (server-side env var). Nothing here ever demotes or lets a client pick a role.
 */
export const ensureCurrentUser = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) fail("UNAUTHENTICATED", "Please sign in to continue.");

    const email = (identity.email ?? "").trim().toLowerCase();
    const name =
      identity.name?.trim() || identity.givenName?.trim() || email.split("@")[0] || "Neighbor";
    const isBootstrapAdmin =
      email !== "" && identity.emailVerified !== false && adminEmails().includes(email);

    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (existing) {
      const patch: Partial<typeof existing> = {};
      if (existing.email !== email) patch.email = email;
      if (existing.name !== name) patch.name = name;
      if (isBootstrapAdmin && existing.role !== "admin") patch.role = "admin";
      if (Object.keys(patch).length > 0) await ctx.db.patch(existing._id, patch);
      return existing._id;
    }

    return await ctx.db.insert("users", {
      clerkId: identity.subject,
      email,
      name,
      role: isBootstrapAdmin ? "admin" : "user",
      isTrustedLender: false,
      createdAt: Date.now(),
    });
  },
});

/** The caller's own profile (null when signed out or not yet synced). */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    return {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      isTrustedLender: user.isTrustedLender,
    };
  },
});
