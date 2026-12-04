import { ConvexError } from "convex/values";

export function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

/** User-safe message from a Convex error (see convex/lib/errors.ts). */
export function errorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    const data = error.data as { message?: string } | string;
    if (typeof data === "string") return data;
    if (data?.message) return data.message;
  }
  return "Something went wrong. Please try again.";
}

const dateFmt = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
const yearFmt = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/** Dates are stored as UTC "YYYY-MM-DD"; format them in UTC so they never shift a day. */
export function formatDate(iso: string, withYear = false) {
  const d = new Date(`${iso}T00:00:00Z`);
  return (withYear ? yearFmt : dateFmt).format(d);
}

export function formatRange(start: string, end: string) {
  if (start === end) return formatDate(start, true);
  return `${formatDate(start)} – ${formatDate(end, true)}`;
}

export function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
export function timeAgo(ms: number, now = Date.now()) {
  const seconds = Math.round((ms - now) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return "just now";
}
