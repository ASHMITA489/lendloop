import { defineSchema, defineTable } from "convex/server";
import { v, type VLiteral, type VUnion } from "convex/values";
import {
  CATEGORIES,
  CONDITIONS,
  LOAN_EVENT_TYPES,
  LOAN_STATUSES,
  ROLES,
} from "./lib/constants";

// Builds a union validator from a const tuple so constants.ts stays the single source of truth.
function literals<T extends string>(values: readonly T[]) {
  return v.union(...values.map((value) => v.literal(value))) as unknown as VUnion<
    T,
    VLiteral<T, "required">[],
    "required"
  >;
}

export const vCategory = literals(CATEGORIES);
export const vCondition = literals(CONDITIONS);
export const vLoanStatus = literals(LOAN_STATUSES);
export const vRole = literals(ROLES);
export const vLoanEventType = literals(LOAN_EVENT_TYPES);

export default defineSchema({
  users: defineTable({
    clerkId: v.string(), // Clerk `subject`
    email: v.string(),
    name: v.string(),
    role: vRole,
    isTrustedLender: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_clerkId", ["clerkId"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: vCategory,
    condition: vCondition,
    description: v.string(),
    isRemoved: v.boolean(), // admin soft-delete; owners hard-delete
    removedBy: v.optional(v.id("users")),
    removedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_removed_category", ["isRemoved", "category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    borrowerId: v.id("users"),
    lenderId: v.id("users"), // denormalised for cheap authorization checks
    startDate: v.string(), // YYYY-MM-DD, compared lexically
    endDate: v.string(),
    status: vLoanStatus,
    createdAt: v.number(),
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_borrower", ["borrowerId"])
    .index("by_borrower_status", ["borrowerId", "status"])
    .index("by_lender", ["lenderId"])
    .index("by_status_endDate", ["status", "endDate"]),

  // Outbox for Convex -> n8n webhooks, also used as the per-loan activity feed.
  // The document _id is the idempotency key (X-LendLoop-Event-Id) sent to n8n.
  automationEvents: defineTable({
    loanId: v.id("loans"),
    type: vLoanEventType,
    status: v.union(
      v.literal("pending"),
      v.literal("delivered"),
      v.literal("failed"),
    ),
    attempts: v.number(),
    lastError: v.optional(v.string()),
    createdAt: v.number(),
    deliveredAt: v.optional(v.number()),
  })
    .index("by_loan", ["loanId"])
    .index("by_status", ["status"]),

  // Written back by n8n. Unique per (loan, day) => retries are no-ops.
  reminders: defineTable({
    loanId: v.id("loans"),
    reminderDate: v.string(), // YYYY-MM-DD
    status: v.union(v.literal("sent"), v.literal("failed")),
    executionId: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_loan_date", ["loanId", "reminderDate"]),

  // Reported by the n8n error workflow. Unique per n8n execution.
  automationErrors: defineTable({
    executionId: v.string(),
    workflow: v.string(),
    node: v.optional(v.string()),
    message: v.string(),
    createdAt: v.number(),
  }).index("by_executionId", ["executionId"]),
});
