import {
  AppError,
  evaluateRelease,
  InvalidInputError,
  NotAllowedError,
  NotFoundError,
  type ConfluencePagesPort,
  type Decision,
  type DecisionKind,
  type DecisionStorePort,
  type Finding,
  type IssueList,
  type JiraReleasesPort,
  type PageLabel,
  type PageSource,
  type PracticeData,
  type Project,
  type ReleaseReport,
  type RuleCode,
  type StoredDecision,
  type Version,
  type VersionCheck,
  type VersionList,
  type VersionSummary,
} from "@shipgate/core";

import { describeAcceptance, describeWithdrawal } from "@/domain/decisionComment";
import type { PracticeRecordPort } from "@/domain/practiceData";
import { openProject, type OpenProject, type Reader } from "@/domain/projectAccess";
import { findChosenVersion, type VersionSelector } from "@/domain/versionChoice";

export interface Clock {
  nowIso(): string;
}

export interface ReleaseServiceDeps {
  readonly jira: JiraReleasesPort;
  readonly confluence: ConfluencePagesPort;
  readonly decisions: DecisionStorePort;
  readonly practiceRecords: Pick<PracticeRecordPort, "load">;
  readonly clock: Clock;
}

export interface FindingChoice {
  readonly version: VersionSelector;
  readonly findingId: string;
}

export interface ReasonedChoice extends FindingChoice {
  readonly reason: string;
}

export interface ReleaseService {
  /** The projects this account may browse, to choose from outside of a project. */
  listProjects(accountId: string): Promise<readonly Project[]>;
  listVersions(reader: Reader): Promise<VersionList>;
  checkVersion(reader: Reader, version: VersionSelector): Promise<VersionCheck>;
  askForException(reader: Reader, choice: ReasonedChoice): Promise<VersionCheck>;
  acceptException(reader: Reader, choice: ReasonedChoice): Promise<VersionCheck>;
  declineRequest(reader: Reader, choice: FindingChoice): Promise<VersionCheck>;
  undoException(reader: Reader, choice: FindingChoice): Promise<VersionCheck>;
}

/** All that an agent gets hold of. Deciding is not handed to the actions at all. */
export type AgentReleaseService = Pick<
  ReleaseService,
  "listVersions" | "checkVersion" | "askForException"
>;

interface PageSources {
  readonly notes: PageSource;
  readonly freezes: PageSource;
  readonly isConfluenceConnected: boolean;
}

/** Everything a report rests on, so that a decision can be shown without reading it all again. */
interface Evidence extends PageSources {
  readonly project: Project;
  readonly version: Version;
  readonly issueList: IssueList;
  readonly requests: readonly StoredDecision[];
  readonly exceptions: readonly StoredDecision[];
}

export const NOT_CONNECTED =
  "ShipGate cannot read Confluence on this site. A site admin has to connect the app to Confluence.";

const MAX_LISTED_VERSIONS = 10;
const MIN_REASON_LENGTH = 10;
const MAX_REASON_LENGTH = 500;
/** The rules whose issue is in the version. A mention in the notes can name any issue. */
const COMMENTED_RULES: ReadonlySet<RuleCode> = new Set([
  "UNFINISHED_ISSUE",
  "OPEN_BLOCKER",
  "MISSING_NOTE",
]);

export function createReleaseService(deps: ReleaseServiceDeps): ReleaseService {
  const { jira, confluence, decisions, practiceRecords, clock } = deps;

  const readPages = async (
    label: PageLabel,
    practice: PracticeData | null,
  ): Promise<{ source: PageSource; isConnected: boolean }> => {
    const knownPageIds = (practice?.pages ?? [])
      .filter((page) => page.label === label)
      .map((page) => page.id);
    try {
      const pages = await confluence.listPages(label, knownPageIds);
      return pages === null
        ? { source: { isRead: false, reason: NOT_CONNECTED }, isConnected: false }
        : { source: { isRead: true, pages }, isConnected: true };
    } catch (error) {
      // Jira's half of the check still works. Anything unexpected, consent included, goes on up.
      if (!(error instanceof AppError)) {
        throw error;
      }
      return { source: { isRead: false, reason: error.message }, isConnected: true };
    }
  };

  const loadPages = async (practice: PracticeData | null): Promise<PageSources> => {
    const [notes, freezes] = await Promise.all([
      readPages("release-notes", practice),
      readPages("release-freeze", practice),
    ]);
    return {
      notes: notes.source,
      freezes: freezes.source,
      isConfluenceConnected: notes.isConnected && freezes.isConnected,
    };
  };

  const listIssues = (
    project: Project,
    version: Version,
    practice: PracticeData | null,
  ): Promise<IssueList> =>
    jira.listIssues(
      version.id,
      practice?.projectKey === project.key ? practice.issues.map((issue) => issue.id) : [],
    );

  const gatherEvidence = async (project: Project, selector: VersionSelector): Promise<Evidence> => {
    const [version, practice] = await Promise.all([
      findChosenVersion(jira, project, selector),
      practiceRecords.load(),
    ]);
    const [issueList, pages, requests, exceptions] = await Promise.all([
      listIssues(project, version, practice),
      loadPages(practice),
      decisions.list("request", version.id),
      decisions.list("exception", version.id),
    ]);
    return { project, version, issueList, ...pages, requests, exceptions };
  };

  const buildReport = (evidence: Evidence, readerId: string): ReleaseReport => {
    const { project, version, issueList, notes, freezes } = evidence;
    const toDecision = (stored: StoredDecision): Decision => ({
      findingKey: stored.findingKey,
      reason: stored.reason,
      person: {
        name: issueList.people.get(stored.accountId) ?? null,
        isYou: stored.accountId === readerId,
      },
      atIso: stored.createdAtIso,
    });
    return evaluateRelease({
      projectKey: project.key,
      version,
      today: clock.nowIso().slice(0, 10),
      issues: issueList.issues,
      hasMoreIssues: issueList.hasMore,
      notes,
      freezes,
      requests: evidence.requests.map(toDecision),
      exceptions: evidence.exceptions.map(toDecision),
    });
  };

  const buildCheck = (
    evidence: Evidence,
    { access }: OpenProject,
    readerId: string,
  ): VersionCheck => ({
    report: buildReport(evidence, readerId),
    isConfluenceConnected: evidence.isConfluenceConnected,
    canDecide: access.canAdminister,
    checkedAtIso: clock.nowIso(),
  });

  /** Opens the finding somebody wants to do something about. */
  const openFinding = async (reader: Reader, opened: OpenProject, choice: FindingChoice) => {
    const evidence = await gatherEvidence(opened.project, choice.version);
    const finding = findFinding(buildReport(evidence, reader.accountId), choice.findingId);
    return { evidence, finding };
  };

  const openForDeciding = async (reader: Reader): Promise<OpenProject> => {
    const opened = await openProject(jira, reader);
    if (!opened.access.canAdminister) {
      throw new NotAllowedError(
        `Only people who administer ${opened.project.key} can accept, decline or undo an exception.`,
      );
    }
    return opened;
  };

  const store = async (
    kind: DecisionKind,
    version: Version,
    finding: Finding,
    accountId: string,
    reason: string,
  ): Promise<StoredDecision> => {
    const decision = {
      findingKey: finding.key,
      reason,
      accountId,
      createdAtIso: clock.nowIso(),
    };
    await decisions.save(kind, version.id, decision);
    return decision;
  };

  return {
    listProjects: (accountId) => jira.listProjects(accountId),

    listVersions: async (reader) => {
      const { project } = await openProject(jira, reader);
      const [versions, practice] = await Promise.all([
        jira.listUnreleasedVersions(project.key),
        practiceRecords.load(),
      ]);
      const pages = await loadPages(practice);
      const summarise = async (version: Version): Promise<VersionSummary> => {
        const [issueList, exceptions] = await Promise.all([
          listIssues(project, version, practice),
          decisions.list("exception", version.id),
        ]);
        const evidence = { project, version, issueList, ...pages, requests: [], exceptions };
        const { result, findings } = buildReport(evidence, reader.accountId);
        const open = findings.filter((finding) => finding.exception === null);
        return { version, result, openFindings: open.length };
      };
      return {
        projectKey: project.key,
        projectName: project.name,
        versions: await Promise.all(versions.slice(0, MAX_LISTED_VERSIONS).map(summarise)),
        unreleasedCount: versions.length,
        isConfluenceConnected: pages.isConfluenceConnected,
      };
    },

    checkVersion: async (reader, version) => {
      const opened = await openProject(jira, reader);
      const evidence = await gatherEvidence(opened.project, version);
      return buildCheck(evidence, opened, reader.accountId);
    },

    askForException: async (reader, choice) => {
      const reason = readReason(choice.reason);
      const opened = await openProject(jira, reader);
      const { evidence, finding } = await openFinding(reader, opened, choice);
      assertCanBeAccepted(finding);
      if (finding.exception !== null) {
        throw new InvalidInputError(`${finding.id} is accepted already.`);
      }
      if (finding.request !== null) {
        throw new InvalidInputError(
          `${finding.id} has an open request already. Someone who administers ${opened.project.key} can accept or decline it.`,
        );
      }
      const request = await store("request", evidence.version, finding, reader.accountId, reason);
      const requests = [...evidence.requests, request];
      return buildCheck({ ...evidence, requests }, opened, reader.accountId);
    },

    acceptException: async (reader, choice) => {
      const reason = readReason(choice.reason);
      const opened = await openForDeciding(reader);
      const { evidence, finding } = await openFinding(reader, opened, choice);
      assertCanBeAccepted(finding);
      if (finding.exception !== null) {
        throw new InvalidInputError(`${finding.id} is accepted already.`);
      }
      // The comment comes first, so that nothing is accepted when Jira does not take it.
      if (COMMENTED_RULES.has(finding.rule) && finding.issueKey !== null) {
        const comment = describeAcceptance(evidence.version, finding, reason);
        await jira.addComment(finding.issueKey, comment);
      }
      const accepted = await store(
        "exception",
        evidence.version,
        finding,
        reader.accountId,
        reason,
      );
      const exceptions = [...evidence.exceptions, accepted];
      return buildCheck({ ...evidence, exceptions }, opened, reader.accountId);
    },

    declineRequest: async (reader, choice) => {
      const opened = await openForDeciding(reader);
      const { evidence, finding } = await openFinding(reader, opened, choice);
      if (finding.exception !== null) {
        throw new InvalidInputError(`${finding.id} is accepted. Undo the exception first.`);
      }
      if (finding.request === null) {
        throw new InvalidInputError(
          `${finding.id} has no open request, so there is nothing to decline.`,
        );
      }
      await decisions.remove("request", evidence.version.id, finding.key);
      const requests = withoutFinding(evidence.requests, finding);
      return buildCheck({ ...evidence, requests }, opened, reader.accountId);
    },

    undoException: async (reader, choice) => {
      const opened = await openForDeciding(reader);
      const { evidence, finding } = await openFinding(reader, opened, choice);
      if (finding.exception === null) {
        throw new InvalidInputError(`${finding.id} is not accepted, so there is nothing to undo.`);
      }
      if (COMMENTED_RULES.has(finding.rule) && finding.issueKey !== null) {
        await jira.addComment(finding.issueKey, describeWithdrawal(evidence.version, finding));
      }
      await decisions.remove("exception", evidence.version.id, finding.key);
      const exceptions = withoutFinding(evidence.exceptions, finding);
      return buildCheck({ ...evidence, exceptions }, opened, reader.accountId);
    },
  };
}

function findFinding({ version, findings }: ReleaseReport, findingId: string): Finding {
  const id = findingId.trim().toUpperCase();
  const finding = findings.find((candidate) => candidate.id.toUpperCase() === id);
  if (finding === undefined) {
    throw new NotFoundError(
      `${version.name} has no finding ${id}. Check it again, because the version may have changed.`,
    );
  }
  return finding;
}

function assertCanBeAccepted({ canBeAccepted, page }: Finding): void {
  if (!canBeAccepted) {
    const title = page === null ? "" : ` "${page.title}"`;
    throw new InvalidInputError(
      `A release freeze cannot be accepted. If its dates are wrong, change them on the page${title}.`,
    );
  }
}

function withoutFinding(
  stored: readonly StoredDecision[],
  { key }: Finding,
): readonly StoredDecision[] {
  return stored.filter((decision) => decision.findingKey !== key);
}

function readReason(value: string): string {
  const reason = value.trim().replace(/\s+/gu, " ");
  if (reason.length < MIN_REASON_LENGTH) {
    throw new InvalidInputError(
      `Say why this is fine in at least ${String(MIN_REASON_LENGTH)} characters, so the next person understands it.`,
    );
  }
  if (reason.length > MAX_REASON_LENGTH) {
    throw new InvalidInputError(
      `Keep the reason to ${String(MAX_REASON_LENGTH)} characters or fewer.`,
    );
  }
  return reason;
}
