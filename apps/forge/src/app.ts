import { createResolverHandlers, type ResolverHandlers } from "@/api/resolvers";
import { createActionHandlers, type ActionHandlers } from "@/api/rovoActions";
import { createScheduledReport } from "@/api/scheduledReport";
import { createAccountReport } from "@/domain/accountReport";
import type { AppPorts } from "@/domain/appPorts";
import { createPracticeDataService } from "@/domain/practiceData";
import { createReleaseService, type Clock } from "@/domain/releaseService";
import type { Logger } from "@/lib/logger";

export interface App {
  readonly resolvers: ResolverHandlers;
  readonly actions: ActionHandlers;
  /** Run once a week by the scheduled trigger. */
  readonly reportAccounts: () => Promise<void>;
}

/** Puts the app together. `index.ts` gives it a real site, `local.ts` one in memory. */
export function createApp(
  ports: AppPorts,
  logger: Logger,
  clock: Clock = { nowIso: () => new Date().toISOString() },
): App {
  const releases = createReleaseService({ ...ports, clock });
  const practiceData = createPracticeDataService({
    jira: ports.jira,
    workspace: ports.practiceWorkspace,
    records: ports.practiceRecords,
    clock,
  });
  const { listVersions, checkVersion, askForException } = releases;

  return {
    resolvers: createResolverHandlers(releases, practiceData, logger),
    actions: createActionHandlers(
      // Only these three, so that no action can reach a decision even by mistake.
      { listVersions, checkVersion, askForException },
      () => ports.getSiteUrl(),
      logger,
    ),
    reportAccounts: createScheduledReport(
      createAccountReport(ports.decisionArchive, ports.personalData),
      logger,
    ),
  };
}
