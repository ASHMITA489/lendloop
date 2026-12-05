/**
 * Demo data for local development and for reviewers.
 * Internal only: runnable from the CLI by someone with deployment access,
 * never from the browser.
 *
 *   npx convex run seed:demo           # a few neighbors and tools
 *   npx convex run seed:overdueLoan    # an approved loan that ended 2 days ago
 */
import { internalMutation, type MutationCtx } from "./_generated/server";
import type { Category, Condition } from "./lib/constants";
import { addDays, todayIso } from "./lib/dates";

async function demoUser(ctx: MutationCtx, key: string, name: string) {
  const clerkId = `demo_${key}`;
  const existing = await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", clerkId))
    .unique();
  if (existing) return existing._id;
  return await ctx.db.insert("users", {
    clerkId,
    name,
    email: `${key}@lendloop.test`,
    role: "user",
    isTrustedLender: false,
    createdAt: Date.now(),
  });
}

async function demoTool(
  ctx: MutationCtx,
  ownerId: Awaited<ReturnType<typeof demoUser>>,
  name: string,
  category: Category,
  condition: Condition,
  description: string,
) {
  const existing = (
    await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
      .take(100)
  ).find((t) => t.name === name && !t.isRemoved);
  if (existing) return existing._id;
  const now = Date.now();
  return await ctx.db.insert("tools", {
    ownerId,
    name,
    category,
    condition,
    description,
    isRemoved: false,
    createdAt: now,
    updatedAt: now,
  });
}

export const demo = internalMutation({
  args: {},
  handler: async (ctx) => {
    const priya = await demoUser(ctx, "priya", "Priya Shah");
    const marco = await demoUser(ctx, "marco", "Marco Rossi");
    await ctx.db.patch(priya, { isTrustedLender: true });
    await demoTool(ctx, priya, "Cordless drill", "power_tools", "good", "18V, two batteries and a bit set.");
    await demoTool(ctx, priya, "Extension ladder", "hand_tools", "fair", "3.5 m aluminium. Heavy, bring a friend.");
    await demoTool(ctx, marco, "4-person tent", "camping", "new", "Used once. Includes footprint and pegs.");
    await demoTool(ctx, marco, "Pasta machine", "kitchen", "good", "Manual roller with two cutters.");
    await demoTool(ctx, marco, "Hedge trimmer", "garden", "worn", "Works fine, blade could use sharpening.");
    return "Seeded demo neighbors and tools";
  },
});

/** Creates an approved loan whose end date was 2 days ago, for the reminder workflow. */
export const overdueLoan = internalMutation({
  args: {},
  handler: async (ctx) => {
    const owner = await demoUser(ctx, "olive", "Olive Owner");
    const borrower = await demoUser(ctx, "oscar", "Oscar Overdue");
    const toolId = await demoTool(ctx, owner, "Camping stove", "camping", "good", "Two burners, gas not included.");
    const today = todayIso();
    const loanId = await ctx.db.insert("loans", {
      toolId,
      borrowerId: borrower,
      lenderId: owner,
      startDate: addDays(today, -5),
      endDate: addDays(today, -2),
      status: "approved",
      createdAt: Date.now(),
      decidedAt: Date.now(),
    });
    return { loanId, borrowerEmail: "oscar@lendloop.test" };
  },
});
