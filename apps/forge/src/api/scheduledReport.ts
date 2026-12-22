import { NeedsAuthenticationError } from "@forge/api";

import { asObject } from "@/lib/json";
import type { Logger } from "@/lib/logger";

/**
 * The weekly job behind the scheduled trigger. Forge does not retry it and ignores what it
 * returns, so a failure is logged here and the next week tries again.
 */
export function createScheduledReport(
  report: () => Promise<void>,
  logger: Logger,
): () => Promise<void> {
  return async () => {
    try {
      await report();
    } catch (error) {
      if (error instanceof NeedsAuthenticationError) {
        throw error;
      }
      // Messages and bodies can name accounts, so only the kind of failure is written down.
      logger.error("account report failed", { reason: describeKind(error) });
    }
  };
}

/** Forge's report call rejects with the response itself, not with an error. */
function describeKind(error: unknown): string {
  const { status } = asObject(error);
  if (typeof status === "number") {
    return `status ${String(status)}`;
  }
  return error instanceof Error ? error.name : "unknown";
}
