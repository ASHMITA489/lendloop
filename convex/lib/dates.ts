// Calendar dates are stored as "YYYY-MM-DD" strings (UTC), which compare
// correctly as plain strings and avoid timezone drift in the database.

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

export function toIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function todayIso(now: number = Date.now()): string {
  return toIsoDate(now);
}

export function addDays(isoDate: string, days: number): string {
  return toIsoDate(new Date(`${isoDate}T00:00:00Z`).getTime() + days * DAY_MS);
}

/** Inclusive number of days between two dates (same day = 1). */
export function daysInclusive(start: string, end: string): number {
  const diff =
    new Date(`${end}T00:00:00Z`).getTime() - new Date(`${start}T00:00:00Z`).getTime();
  return Math.round(diff / DAY_MS) + 1;
}

/** Inclusive ranges [aStart, aEnd] and [bStart, bEnd] share at least one day. */
export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string) {
  return aStart <= bEnd && bStart <= aEnd;
}
