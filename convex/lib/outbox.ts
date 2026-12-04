/**
 * Transactional outbox. Call from a mutation in the SAME transaction as the
 * loan change: either both the state change and the event are committed, or
 * neither is. Delivery happens asynchronously in internal.webhooks.deliver.
 */
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { LoanEventType } from "./constants";

export async function enqueueLoanEvent(
  ctx: MutationCtx,
  loanId: Id<"loans">,
  type: LoanEventType,
) {
  const eventId = await ctx.db.insert("automationEvents", {
    loanId,
    type,
    status: "pending",
    attempts: 0,
    createdAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.webhooks.deliver, { eventId });
  return eventId;
}
