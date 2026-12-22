export type RuleCode =
  | "UNFINISHED_ISSUE"
  | "OPEN_BLOCKER"
  | "FREEZE"
  | "MISSING_NOTE"
  | "NOTE_WITHOUT_ISSUE"
  | "NO_NOTES";

export type Severity = "BLOCK" | "WARN";

/** EMPTY is its own result, because a version with nothing in it must never look like a pass. */
export type ReleaseResult = "NOT_READY" | "REVIEW" | "READY" | "EMPTY";

export interface Version {
  readonly id: string;
  readonly name: string;
  readonly releaseDate: string | null;
}

export interface IssueReference {
  readonly key: string;
  readonly summary: string;
}

/** Only the key and whether it is done: a blocker can be in a project the reader may not open. */
export interface Blocker {
  readonly key: string;
  readonly isDone: boolean;
}

export interface VersionIssue extends IssueReference {
  /** Only ever shown, never compared: status names are translated and customised. */
  readonly statusName: string;
  readonly isDone: boolean;
  readonly labels: readonly string[];
  /** Every issue that blocks this one, done or not, so that the rules decide and not the reader. */
  readonly blockers: readonly Blocker[];
}

export interface PageReference {
  readonly pageId: string;
  readonly title: string;
}

export interface SitePage extends PageReference {
  /** An ADF document, unchecked, because anyone on the site can write it. */
  readonly body: unknown;
}

/** "Not read" keeps its reason, so that no pages and no permission never look the same. */
export type PageSource =
  | { readonly isRead: true; readonly pages: readonly SitePage[] }
  | { readonly isRead: false; readonly reason: string };

/** Never an account id: answers reach people and language models. */
export interface Person {
  readonly name: string | null;
  readonly isYou: boolean;
}

/** Someone asked for an exception, or accepted one. */
export interface Decision {
  readonly findingKey: string;
  readonly reason: string;
  readonly person: Person;
  readonly atIso: string;
}

export interface FreezeWindow {
  readonly page: PageReference;
  readonly firstDay: string;
  readonly lastDay: string;
  readonly reason: string;
}

export interface FreezePage {
  readonly page: PageReference;
  readonly windows: readonly FreezeWindow[];
  /** Dates that could not be turned into a window. They are shown, never dropped. */
  readonly problems: readonly string[];
}

export interface Finding {
  /** Short form of `key`, for people and agents to quote. */
  readonly id: string;
  /** Version, rule and target: decisions are stored and matched by this, so it survives a re-check. */
  readonly key: string;
  readonly rule: RuleCode;
  readonly severity: Severity;
  readonly issueKey: string | null;
  readonly blockerKey: string | null;
  /** The page to change, when the fix is made in Confluence. */
  readonly page: PageReference | null;
  readonly message: string;
  readonly fix: string;
  /** False for a freeze: the page that declares it is the only place to change it. */
  readonly canBeAccepted: boolean;
  readonly request: Decision | null;
  /** An accepted exception. The finding stays listed but is no longer open. */
  readonly exception: Decision | null;
}

export interface NotChecked {
  readonly subject: string;
  readonly reason: string;
  readonly page: PageReference | null;
}

/** The day a version is judged for. A freeze that is on today counts as well. */
export interface ReleaseDay {
  readonly day: string;
  readonly source: "release-date" | "today";
}

export interface ReleaseReport {
  readonly projectKey: string;
  readonly version: Version;
  readonly result: ReleaseResult;
  readonly summary: string;
  readonly date: ReleaseDay;
  readonly issueCount: number;
  /** BLOCK before WARN, then in the order of RuleCode, then by issue number. */
  readonly findings: readonly Finding[];
  readonly notChecked: readonly NotChecked[];
  /** Done issues the notes still lack: the input for a draft, also when no page exists yet. */
  readonly missingNotes: readonly IssueReference[];
  readonly notesPages: readonly PageReference[];
  /** Every freeze page of the site, because a freeze is not tied to one version. */
  readonly freezePages: readonly PageReference[];
}

export interface ReleaseFacts {
  readonly projectKey: string;
  readonly version: Version;
  /** YYYY-MM-DD in UTC. An input, so that the same facts always give the same report. */
  readonly today: string;
  readonly issues: readonly VersionIssue[];
  /** The version holds more issues than were read. */
  readonly hasMoreIssues: boolean;
  readonly notes: PageSource;
  readonly freezes: PageSource;
  readonly requests?: readonly Decision[];
  readonly exceptions?: readonly Decision[];
}

/** How many issues of a version are read, so that one check stays within Forge's time limit. */
export const MAX_ISSUES = 500;
