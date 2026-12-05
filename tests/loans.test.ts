import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { day, drill, expectCode, makeAdmin, setup, signIn } from "./helpers";

async function world() {
  const t = setup();
  const ana = await signIn(t, "Ana"); // lender
  const ben = await signIn(t, "Ben"); // borrower
  const cy = await signIn(t, "Cy"); // stranger
  const toolId = await ana.mutation(api.tools.create, drill);
  return { t, ana, ben, cy, toolId };
}

describe("requesting", () => {
  test("cannot borrow your own tool", async () => {
    const { ana, toolId } = await world();
    await expectCode(
      ana.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) }),
      "INVALID_INPUT",
    );
  });

  test("rejects invalid date ranges", async () => {
    const { ben, toolId } = await world();
    const bad = [
      { startDate: day(-1), endDate: day(1) }, // past
      { startDate: day(3), endDate: day(1) }, // end before start
      { startDate: day(1), endDate: day(60) }, // too long
      { startDate: "2026-02-30", endDate: "2026-03-01" }, // not a real date
    ];
    for (const range of bad) {
      await expectCode(ben.mutation(api.loans.request, { toolId, ...range }), "INVALID_INPUT");
    }
  });

  test("creates an outbox event for the lender", async () => {
    const { t, ben, toolId } = await world();
    const loanId = await ben.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });
    const events = await t.run((ctx) =>
      ctx.db
        .query("automationEvents")
        .withIndex("by_loan", (q) => q.eq("loanId", loanId))
        .collect(),
    );
    expect(events.map((e) => e.type)).toEqual(["loan.requested"]);
  });
});

describe("approval rules", () => {
  test("only the lender can approve; strangers can't even see the request", async () => {
    const { ana, ben, cy, toolId } = await world();
    const loanId = await ben.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });
    await expectCode(ben.mutation(api.loans.approve, { loanId }), "FORBIDDEN");
    await expectCode(cy.mutation(api.loans.approve, { loanId }), "NOT_FOUND");
    await ana.mutation(api.loans.approve, { loanId });
  });

  test("approving declines overlapping pending requests and blocks double booking", async () => {
    const { ana, ben, cy, toolId } = await world();
    const first = await ben.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(3),
    });
    const overlapping = await cy.mutation(api.loans.request, {
      toolId,
      startDate: day(2),
      endDate: day(4),
    });
    const later = await cy.mutation(api.loans.request, {
      toolId,
      startDate: day(10),
      endDate: day(11),
    });

    await ana.mutation(api.loans.approve, { loanId: first });
    const incoming = await ana.query(api.loans.incoming, { today: day(0) });
    const status = (id: string) => incoming.find((l) => l._id === id)?.status;
    expect(status(overlapping)).toBe("declined");
    expect(status(later)).toBe("pending");

    await expectCode(
      cy.mutation(api.loans.request, { toolId, startDate: day(3), endDate: day(5) }),
      "CONFLICT",
    );
  });

  test("state machine rejects invalid transitions", async () => {
    const { ana, ben, toolId } = await world();
    const loanId = await ben.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });
    await expectCode(ana.mutation(api.loans.markReturned, { loanId }), "CONFLICT");
    await ana.mutation(api.loans.decline, { loanId });
    await expectCode(ana.mutation(api.loans.approve, { loanId }), "CONFLICT");
    await expectCode(ben.mutation(api.loans.cancel, { loanId }), "CONFLICT");
  });
});

describe("returning", () => {
  test("lender or admin can mark returned; borrower cannot", async () => {
    const { t, ana, ben, toolId } = await world();
    const boss = await signIn(t, "Boss");
    await makeAdmin(t, boss);

    const loanId = await ben.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(1),
    });
    await ana.mutation(api.loans.approve, { loanId });
    expect((await ana.query(api.tools.list, { today: day(0) }))[0].status).toBe("on_loan");

    await expectCode(ben.mutation(api.loans.markReturned, { loanId }), "FORBIDDEN");
    await boss.mutation(api.loans.markReturned, { loanId });
    expect((await ana.query(api.tools.list, { today: day(0) }))[0].status).toBe("available");
  });

  test("owner cannot delete a tool while it is lent out", async () => {
    const { ana, ben, toolId } = await world();
    const loanId = await ben.mutation(api.loans.request, {
      toolId,
      startDate: day(0),
      endDate: day(1),
    });
    await ana.mutation(api.loans.approve, { loanId });
    await expectCode(ana.mutation(api.tools.remove, { toolId }), "CONFLICT");
  });
});

describe("time-dependent views", () => {
  // Queries take "today" as an argument (they must not read the clock), so the
  // same data yields different availability on different days.
  test("availability and overdue status follow the day passed in", async () => {
    const { ana, ben, toolId } = await world();
    const loanId = await ben.mutation(api.loans.request, {
      toolId,
      startDate: day(1),
      endDate: day(2),
    });
    await ana.mutation(api.loans.approve, { loanId });

    const statusOn = async (d: number) =>
      (await ana.query(api.tools.list, { today: day(d) }))[0].status;
    expect(await statusOn(0)).toBe("available"); // booked from tomorrow
    expect(await statusOn(1)).toBe("on_loan");

    const overdueOn = async (d: number) =>
      (await ben.query(api.loans.myRequests, { today: day(d) }))[0].isOverdue;
    expect(await overdueOn(2)).toBe(false); // due today
    expect(await overdueOn(3)).toBe(true);
  });

  test("rejects a malformed day", async () => {
    const { ana } = await world();
    await expectCode(ana.query(api.tools.list, { today: "tomorrow" }), "INVALID_INPUT");
  });
});
