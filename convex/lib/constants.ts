// Shared constants. Imported by both Convex functions and the Next.js UI.

export const CATEGORIES = [
  "power_tools",
  "hand_tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "sports",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  power_tools: "Power tools",
  hand_tools: "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  cleaning: "Cleaning",
  sports: "Sports",
  other: "Other",
};

export const CONDITIONS = ["new", "good", "fair", "worn"] as const;
export type Condition = (typeof CONDITIONS)[number];

export const LOAN_STATUSES = [
  "pending",
  "approved",
  "declined",
  "cancelled",
  "returned",
] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

// Outbound webhook event types. Each maps to exactly one recipient (see convex/webhooks.ts).
export const LOAN_EVENT_TYPES = [
  "loan.requested", // -> lender
  "loan.approved", // -> borrower
  "loan.declined", // -> borrower
  "loan.cancelled", // -> lender
  "loan.returned", // -> borrower
] as const;
export type LoanEventType = (typeof LOAN_EVENT_TYPES)[number];

export const ROLES =["admin", "user"] as const;
export type Role = (typeof ROLES)[number];

export const LIMITS = {
  toolName: 80,
  description: 500,
  maxLoanDays: 30,
  maxAdvanceDays: 180,
  maxListingsPerUser: 50,
  maxPendingRequestsPerUser: 20,
  maxPendingRequestsPerTool: 50,
  // Approved loans on one tool can't overlap and start at most maxAdvanceDays ahead,
  // so their number is naturally small; this is a safety bound for reads.
  approvedLoansScanLimit: 500,
  listPageSize: 200,
  webhookMaxAttempts: 5,
  signatureToleranceSeconds: 300,
} as const;
