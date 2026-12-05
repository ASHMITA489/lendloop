"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/components/ui/toast";
import { errorMessage, todayIso } from "./utils";

/**
 * Today's date (UTC, YYYY-MM-DD) for queries that depend on it. Convex queries
 * must not read the clock, so the client passes the day in and this hook rolls
 * it over at UTC midnight, which re-subscribes the queries with the new date.
 */
export function useToday() {
  const [today, setToday] = useState(todayIso);
  useEffect(() => {
    const now = new Date();
    const nextMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    const timer = setTimeout(() => setToday(todayIso()), nextMidnight - now.getTime() + 1000);
    return () => clearTimeout(timer);
  }, [today]);
  return today;
}

/**
 * Runs a mutation with a per-action pending key and toast feedback.
 *   const { run, pending } = useRun();
 *   run(`approve:${id}`, () => approve({ loanId: id }), "Approved");
 */
export function useRun() {
  const toast = useToast();
  const [pending, setPending] = useState<string | null>(null);

  async function run(key: string, fn: () => Promise<unknown>, successMessage?: string) {
    setPending(key);
    try {
      await fn();
      if (successMessage) toast.success(successMessage);
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    } finally {
      setPending(null);
    }
  }

  return { run, pending };
}
