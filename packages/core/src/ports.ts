import type { AdfNode } from "./adf";
import type { SitePage, Version, VersionIssue } from "./releaseReport";

export interface Project {
  readonly id: string;
  readonly key: string;
  readonly name: string;
}

export interface ProjectAccess {
  readonly canBrowse: boolean;
  readonly canAdminister: boolean;
}

export interface IssueList {
  readonly issues: readonly VersionIssue[];
  readonly hasMore: boolean;
  /** Display name by account id of the people these issues name, the only way to show a name. */
  readonly people: ReadonlyMap<string, string>;
}

export interface JiraReleasesPort {
  /** The projects this account may browse. Software projects first, then by name. */
  listProjects(accountId: string): Promise<Project[]>;
  /** Null when the project is missing or hidden from the app. */
  findProject(projectKey: string): Promise<Project | null>;
  getAccess(project: Project, accountId: string): Promise<ProjectAccess>;
  /** Newest first, every page of the list, without archived versions. */
  listUnreleasedVersions(projectKey: string): Promise<Version[]>;
  /** Null when the version is gone, or belongs to another project than the caller was checked for. */
  findVersion(project: Project, versionId: string): Promise<Version | null>;
  /** Jira's search lags behind writes, so issues known to be in the version are named. */
  listIssues(versionId: string, knownIssueIds: readonly string[]): Promise<IssueList>;
  /** Written as the person using the app, never as the app. */
  addComment(issueKey: string, body: AdfNode): Promise<void>;
}

export type PageLabel = "release-notes" | "release-freeze";

export interface ConfluencePagesPort {
  /**
   * Oldest first, or null when Confluence is not connected. Confluence needs a while to index a
   * new label, so pages known to carry it are asked for by id as well.
   */
  listPages(label: PageLabel, knownPageIds: readonly string[]): Promise<SitePage[] | null>;
}

export type DecisionKind = "request" | "exception";

export interface StoredDecision {
  readonly findingKey: string;
  readonly reason: string;
  readonly accountId: string;
  readonly createdAtIso: string;
}

/** One entry per finding, so that two people deciding at once cannot undo each other. */
export interface DecisionStorePort {
  list(kind: DecisionKind, versionId: string): Promise<StoredDecision[]>;
  save(kind: DecisionKind, versionId: string, decision: StoredDecision): Promise<void>;
  remove(kind: DecisionKind, versionId: string, findingKey: string): Promise<void>;
}
