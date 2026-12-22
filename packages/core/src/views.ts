import type { PageLabel, Project } from "./ports";
import type { ReleaseReport, ReleaseResult, Version } from "./releaseReport";

/** What a resolver or an action sends back: the answer, or a reason a person can act on. */
export type Reply<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } };

export interface VersionSummary {
  readonly version: Version;
  readonly result: ReleaseResult;
  readonly openFindings: number;
}

export interface VersionList {
  readonly projectKey: string;
  readonly projectName: string;
  /** At most 10, newest first, because each one needs a search in Jira. */
  readonly versions: readonly VersionSummary[];
  /** All of them, so that a list that leaves some out can say so. */
  readonly unreleasedCount: number;
  readonly isConfluenceConnected: boolean;
}

export interface VersionCheck {
  readonly report: ReleaseReport;
  readonly isConfluenceConnected: boolean;
  /** Whether the reader may accept, decline and undo. The server checks it again on every call. */
  readonly canDecide: boolean;
  readonly checkedAtIso: string;
}

export interface PracticeTarget {
  readonly id: string;
  readonly key: string;
  readonly name: string;
}

/** Practice items the app created, so that it can remove exactly those. */
export interface PracticeData {
  readonly projectKey: string;
  readonly versions: readonly {
    readonly id: string;
    readonly name: string;
    readonly lesson: string;
  }[];
  readonly issues: readonly {
    readonly id: string;
    readonly key: string;
    readonly title: string;
  }[];
  readonly pages: readonly {
    readonly id: string;
    readonly title: string;
    readonly label: PageLabel;
  }[];
  readonly isComplete: boolean;
}

/** What each resolver answers, by name. The app and its screens are both checked against it. */
export interface ResolverAnswers {
  readonly listProjects: readonly Project[];
  readonly listVersions: VersionList;
  readonly checkVersion: VersionCheck;
  readonly askForException: VersionCheck;
  readonly acceptException: VersionCheck;
  readonly declineRequest: VersionCheck;
  readonly undoException: VersionCheck;
  readonly getPracticeData: PracticeData | null;
  readonly listPracticeSpaces: readonly PracticeTarget[];
  readonly addPracticeData: PracticeData;
  readonly removePracticeData: null;
}
