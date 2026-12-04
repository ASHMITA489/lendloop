/**
 * Role-based access control.
 *
 * Every public Convex function is built with one of these wrappers, so the
 * authorization check cannot be forgotten in an individual handler:
 *
 *   query           – anonymous allowed (only used for the public landing list)
 *   userQuery/userMutation   – signed-in user with a synced `users` row
 *   adminQuery/adminMutation – as above, and role === "admin"
 *
 * The role always comes from the `users` table, never from the client or
 * from token claims the user could influence.
 */
import {
  customCtx,
  customMutation,
  customQuery,
} from "convex-helpers/server/customFunctions";
import type { Doc } from "../_generated/dataModel";
import { mutation, query, type QueryCtx } from "../_generated/server";
import { fail } from "./errors";

export async function getCurrentUser(ctx: QueryCtx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
    .unique();
}

export async function requireUser(ctx: QueryCtx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) fail("UNAUTHENTICATED", "Please sign in to continue.");
  return user;
}

export async function requireAdmin(ctx: QueryCtx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") fail("FORBIDDEN", "Admins only.");
  return user;
}

export const userQuery = customQuery(
  query,
  customCtx(async (ctx) => ({ user: await requireUser(ctx) })),
);
export const userMutation = customMutation(
  mutation,
  customCtx(async (ctx) => ({ user: await requireUser(ctx) })),
);
export const adminQuery = customQuery(
  query,
  customCtx(async (ctx) => ({ user: await requireAdmin(ctx) })),
);
export const adminMutation = customMutation(
  mutation,
  customCtx(async (ctx) => ({ user: await requireAdmin(ctx) })),
);

/** First name only: the most we ever reveal about one user to another. */
export function firstName(user: Pick<Doc<"users">, "name"> | null | undefined): string {
  if (!user) return "A neighbor";
  return user.name.trim().split(/\s+/)[0] || "A neighbor";
}
