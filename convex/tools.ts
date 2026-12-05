import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { query, type QueryCtx } from "./_generated/server";
import { firstName, userMutation, userQuery } from "./lib/auth";
import { LIMITS } from "./lib/constants";
import { fail } from "./lib/errors";
import {
  approvedLoansForTool,
  declinePendingRequests,
  pendingLoansForTool,
  toolAvailability,
} from "./lib/loanHelpers";
import { cleanText, requireDay } from "./lib/validators";
import { vCategory, vCondition } from "./schema";

async function activeTools(ctx: QueryCtx, category?: Doc<"tools">["category"]) {
  return await ctx.db
    .query("tools")
    .withIndex("by_removed_category", (q) =>
      category ? q.eq("isRemoved", false).eq("category", category) : q.eq("isRemoved", false),
    )
    .order("desc")
    .take(LIMITS.listPageSize);
}

/** Loads a tool the caller owns. Missing and not-yours look identical (no existence leak). */
async function loadOwnTool(ctx: QueryCtx, toolId: Id<"tools">, userId: Id<"users">) {
  const tool = await ctx.db.get(toolId);
  if (!tool || tool.ownerId !== userId) fail("NOT_FOUND", "Listing not found.");
  if (tool.isRemoved) fail("CONFLICT", "This listing has been removed.");
  return tool;
}

/**
 * PUBLIC (no auth). Data minimization: returns only name and category of tools
 * that are available right now. No owner, description, condition or dates.
 */
export const listPublic = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const today = requireDay(args.today);
    const tools = await activeTools(ctx);
    const result: { _id: Id<"tools">; name: string; category: Doc<"tools">["category"] }[] = [];
    for (const tool of tools) {
      const { status } = await toolAvailability(ctx, tool._id, today);
      if (status === "available") {
        result.push({ _id: tool._id, name: tool.name, category: tool.category });
      }
    }
    return result;
  },
});

/** All active tools with derived availability, optionally filtered by category. */
export const list = userQuery({
  args: { category: v.optional(vCategory), today: v.string() },
  handler: async (ctx, args) => {
    const today = requireDay(args.today);
    const tools = await activeTools(ctx, args.category);
    return await Promise.all(
      tools.map(async (tool) => {
        const owner = await ctx.db.get(tool.ownerId);
        const availability = await toolAvailability(ctx, tool._id, today);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          ownerName: firstName(owner),
          ownerIsTrusted: owner?.isTrustedLender ?? false,
          isMine: tool.ownerId === ctx.user._id,
          ...availability,
        };
      }),
    );
  },
});

export const myListings = userQuery({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const today = requireDay(args.today);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", ctx.user._id))
      .order("desc")
      .take(LIMITS.listPageSize);
    return await Promise.all(
      tools.map(async (tool) => ({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        isRemoved: tool.isRemoved,
        removedByAdmin: tool.isRemoved && tool.removedBy !== ctx.user._id,
        pendingRequests: tool.isRemoved ? 0 : (await pendingLoansForTool(ctx, tool._id)).length,
        ...(await toolAvailability(ctx, tool._id, today)),
      })),
    );
  },
});

const toolFields = {
  name: v.string(),
  category: vCategory,
  condition: vCondition,
  description: v.string(),
};

function cleanToolFields(args: { name: string; description: string }) {
  return {
    name: cleanText(args.name, "Name", 2, LIMITS.toolName),
    description: cleanText(args.description, "Description", 0, LIMITS.description),
  };
}

export const create = userMutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const owned = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", ctx.user._id))
      .take(LIMITS.maxListingsPerUser + 1);
    if (owned.filter((t) => !t.isRemoved).length >= LIMITS.maxListingsPerUser) {
      fail("CONFLICT", `You can have at most ${LIMITS.maxListingsPerUser} active listings.`);
    }
    const now = Date.now();
    return await ctx.db.insert("tools", {
      ...cleanToolFields(args),
      category: args.category,
      condition: args.condition,
      ownerId: ctx.user._id,
      isRemoved: false,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const update = userMutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...args }) => {
    await loadOwnTool(ctx, toolId, ctx.user._id);
    await ctx.db.patch(toolId, {
      ...cleanToolFields(args),
      category: args.category,
      condition: args.condition,
      updatedAt: Date.now(),
    });
  },
});

/**
 * Owner deletes a listing. Soft delete keeps loan history auditable.
 * Blocked while the tool is lent out or booked; pending requests are declined
 * (and the borrowers notified).
 */
export const remove = userMutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    await loadOwnTool(ctx, toolId, ctx.user._id);
    if ((await approvedLoansForTool(ctx, toolId)).length > 0) {
      fail("CONFLICT", "This tool is lent out or booked. Mark it returned before deleting.");
    }
    await declinePendingRequests(ctx, toolId);
    await ctx.db.patch(toolId, {
      isRemoved: true,
      removedBy: ctx.user._id,
      removedAt: Date.now(),
    });
  },
});
