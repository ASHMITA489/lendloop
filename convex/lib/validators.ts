import { LIMITS, type LoanStatus } from "./constants";
import { addDays, daysInclusive, isIsoDate, todayIso } from "./dates";
import { fail } from "./errors";

/** Trims and enforces a length range; rejects control characters. */
export function cleanText(value: string, field: string, min: number, max: number): string {
  const trimmed = value.trim().replace(/\s+/g, (ws) => (ws.includes("\n") ? "\n" : " "));
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(trimmed)) {
    fail("INVALID_INPUT", `${field} contains invalid characters.`);
  }
  if (trimmed.length < min) fail("INVALID_INPUT", `${field} is required.`);
  if (trimmed.length > max) fail("INVALID_INPUT", `${field} must be at most ${max} characters.`);
  return trimmed;
}

/**
 * Queries receive "today" from the client instead of reading the clock: Convex
 * caches query results and re-runs them when their data or arguments change,
 * not when time passes. The value only affects how availability is displayed
 * to the caller; it never grants access or changes data.
 */
export function requireDay(today: string): string {
  if (!isIsoDate(today)) fail("INVALID_INPUT", "today must be YYYY-MM-DD.");
  return today;
}

export function validateLoanDates(startDate: string, endDate: string, now = Date.now()) {
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) {
    fail("INVALID_INPUT", "Dates must be in YYYY-MM-DD format.");
  }
  const today = todayIso(now);
  if (startDate < today) fail("INVALID_INPUT", "Start date cannot be in the past.");
  if (endDate < startDate) fail("INVALID_INPUT", "End date must be on or after the start date.");
  if (startDate > addDays(today, LIMITS.maxAdvanceDays)) {
    fail("INVALID_INPUT", `Requests can be made at most ${LIMITS.maxAdvanceDays} days ahead.`);
  }
  if (daysInclusive(startDate, endDate) > LIMITS.maxLoanDays) {
    fail("INVALID_INPUT", `A loan can last at most ${LIMITS.maxLoanDays} days.`);
  }
}

/**
 * Loan state machine. Anything not listed here is rejected.
 *   pending  -> approved | declined | cancelled
 *   approved -> returned
 */
const TRANSITIONS: Record<LoanStatus, readonly LoanStatus[]> = {
  pending: ["approved", "declined", "cancelled"],
  approved: ["returned"],
  declined: [],
  cancelled: [],
  returned: [],
};

export function assertTransition(from: LoanStatus, to: LoanStatus) {
  if (!TRANSITIONS[from].includes(to)) {
    fail("CONFLICT", `This request is already ${from} and cannot be ${to}.`);
  }
}
