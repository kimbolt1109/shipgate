import type { ConfluencePagesPort, DecisionStorePort, JiraReleasesPort } from "@shipgate/core";

import type { DecisionArchivePort, PersonalDataPort } from "@/domain/accountReport";
import type { PracticeRecordPort, PracticeWorkspacePort } from "@/domain/practiceData";

/** Everything outside the app. A real site and the in-memory one both provide this. */
export interface AppPorts {
  readonly jira: JiraReleasesPort;
  readonly confluence: ConfluencePagesPort;
  readonly decisions: DecisionStorePort;
  readonly decisionArchive: DecisionArchivePort;
  readonly personalData: PersonalDataPort;
  readonly practiceRecords: PracticeRecordPort;
  readonly practiceWorkspace: PracticeWorkspacePort;
  /** The address of the site, so that answers can carry links that work outside Atlassian. */
  getSiteUrl(): Promise<string>;
}
