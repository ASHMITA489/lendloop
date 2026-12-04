/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect } from "vitest";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { addDays, todayIso } from "../convex/lib/dates";

export const modules = import.meta.glob("../convex/**/*.ts");

export function setup() {
  return convexTest(schema, modules);
}

export type T = ReturnType<typeof setup>;

/** Signs a user in (fake Clerk identity) and syncs their users row. */
export async function signIn(t: T, name: string, email = `${name.toLowerCase()}@example.com`) {
  const as = t.withIdentity({ subject: `user_${name}`, name, email, emailVerified: true });
  const userId = await as.mutation(api.users.ensureCurrentUser, {});
  return Object.assign(as, { userId });
}

export async function makeAdmin(t: T, who: { userId: string }) {
  await t.run(async (ctx) => {
    await ctx.db.patch(who.userId as never, { role: "admin" });
  });
}

export const day = (offset: number) => addDays(todayIso(), offset);

export const drill = {
  name: "Cordless drill",
  category: "power_tools" as const,
  condition: "good" as const,
  description: "18V with two batteries",
};

/** Asserts a Convex function rejected with our structured error code. */
export async function expectCode(promise: Promise<unknown>, code: string) {
  const err = await promise.then(
    () => null,
    (e: unknown) => e as { data?: { code?: string }; message?: string },
  );
  expect(err, `expected ${code} error`).not.toBeNull();
  const actual = err?.data?.code ?? err?.message ?? "";
  expect(actual).toContain(code);
}
