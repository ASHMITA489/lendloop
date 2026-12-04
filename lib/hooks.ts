"use client";

import { useState } from "react";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "./utils";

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
