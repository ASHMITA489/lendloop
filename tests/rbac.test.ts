import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { day, drill, expectCode, makeAdmin, setup, signIn } from "./helpers";

afterEach(() => vi.unstubAllEnvs());

describe("public access", () => {
  test("public list exposes only name and category of available tools", async () => {
    const t = setup();
    const ana = await signIn(t, "Ana");
    const ben = await signIn(t, "Ben");
    await ana.mutation(api.tools.create, drill);
    const ladderId = await ana.mutation(api.tools.create, {
      ...drill,
      name: "Ladder",
      category: "hand_tools",
    });
    // Ladder goes on loan today -> must disappear from the public list.
    const loanId = await ben.mutation(api.loans.request, {
      toolId: ladderId,
      startDate: day(0),
      endDate: day(2),
    });
    await ana.mutation(api.loans.approve, { loanId });

    const list = await t.query(api.tools.listPublic, { today: day(0) });
    expect(list).toHaveLength(1);
    expect(Object.keys(list[0]).sort()).toEqual(["_id", "category", "name"]);
    expect(list[0].name).toBe("Cordless drill");
  });

  test("anonymous callers cannot use authenticated functions", async () => {
    const t = setup();
    await expectCode(t.query(api.tools.list, { today: day(0) }), "UNAUTHENTICATED");
    await expectCode(t.mutation(api.tools.create, drill), "UNAUTHENTICATED");
  });
});

describe("ownership", () => {
  test("users cannot edit or delete someone else's listing", async () => {
    const t = setup();
    const ana = await signIn(t, "Ana");
    const ben = await signIn(t, "Ben");
    const toolId = await ana.mutation(api.tools.create, drill);

    await expectCode(ben.mutation(api.tools.update, { toolId, ...drill, name: "Mine" }), "NOT_FOUND");
    await expectCode(ben.mutation(api.tools.remove, { toolId }), "NOT_FOUND");
    await ana.mutation(api.tools.update, { toolId, ...drill, name: "Drill v2" });
  });

  test("users see only their own requests and incoming requests", async () => {
    const t = setup();
    const ana = await signIn(t, "Ana");
    const ben = await signIn(t, "Ben");
    const cy = await signIn(t, "Cy");
    const toolId = await ana.mutation(api.tools.create, drill);
    await ben.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });

    expect(await ana.query(api.loans.incoming, { today: day(0) })).toHaveLength(1);
    expect(await ben.query(api.loans.myRequests, { today: day(0) })).toHaveLength(1);
    expect(await cy.query(api.loans.incoming, { today: day(0) })).toHaveLength(0);
    expect(await cy.query(api.loans.myRequests, { today: day(0) })).toHaveLength(0);
  });
});

describe("admin role", () => {
  test("regular users cannot call admin functions", async () => {
    const t = setup();
    const ana = await signIn(t, "Ana");
    const toolId = await ana.mutation(api.tools.create, drill);

    await expectCode(ana.query(api.admin.allLoans, { today: day(0) }), "FORBIDDEN");
    await expectCode(ana.mutation(api.admin.removeListing, { toolId }), "FORBIDDEN");
    await expectCode(
      ana.mutation(api.admin.setTrustedLender, { userId: ana.userId, trusted: true }),
      "FORBIDDEN",
    );
  });

  test("admins can remove any listing and mark trusted lenders", async () => {
    const t = setup();
    const ana = await signIn(t, "Ana");
    const boss = await signIn(t, "Boss");
    await makeAdmin(t, boss);
    const toolId = await ana.mutation(api.tools.create, drill);

    await boss.mutation(api.admin.setTrustedLender, { userId: ana.userId, trusted: true });
    const [listed] = await ana.query(api.tools.list, { today: day(0) });
    expect(listed.ownerIsTrusted).toBe(true);

    await boss.mutation(api.admin.removeListing, { toolId });
    expect(await ana.query(api.tools.list, { today: day(0) })).toHaveLength(0);
    const [mine] = await ana.query(api.tools.myListings, { today: day(0) });
    expect(mine.removedByAdmin).toBe(true);
  });

  test("admin role comes only from server-side ADMIN_EMAILS", async () => {
    vi.stubEnv("ADMIN_EMAILS", "boss@example.com");
    const t = setup();
    const boss = await signIn(t, "Boss");
    const ana = await signIn(t, "Ana");
    expect((await boss.query(api.users.me, {}))?.role).toBe("admin");
    expect((await ana.query(api.users.me, {}))?.role).toBe("user");
  });

  test("unverified email is not promoted even if listed", async () => {
    vi.stubEnv("ADMIN_EMAILS", "boss@example.com");
    const t = setup();
    const fake = t.withIdentity({
      subject: "user_fake",
      name: "Fake",
      email: "boss@example.com",
      emailVerified: false,
    });
    await fake.mutation(api.users.ensureCurrentUser, {});
    expect((await fake.query(api.users.me, {}))?.role).toBe("user");
  });
});
