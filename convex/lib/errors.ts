import { ConvexError } from "convex/values";

export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "CONFLICT";

/**
 * Throws a structured error that reaches the client as `error.data`.
 * Messages are written to be safe to show to the user: they never include
 * other users' data or internal ids.
 */
export function fail(code: ErrorCode, message: string): never {
  throw new ConvexError({ code, message });
}
