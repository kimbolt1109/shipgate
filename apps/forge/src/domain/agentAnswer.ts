import {
  getIssuePath,
  getPagePath,
  type Decision,
  type Finding,
  type NotChecked,
  type Person,
  type ReleaseDay,
  type ReleaseReport,
  type ReleaseResult,
  type Severity,
  type VersionCheck,
  type VersionList,
} from "@shipgate/core";

/**
 * What an agent is told: short texts it can quote, and full links, because it may work outside
 * Atlassian. No account id is in any of it, and Forge limits an answer to 1 MB.
 */

export interface AgentVersionList {
  readonly project: string;
  readonly versions: readonly {
    readonly version: string;
    readonly releaseDate?: string;
    readonly result: ReleaseResult;
    readonly openFindings: number;
  }[];
  readonly unreleasedVersions: number;
  readonly notChecked?: string;
}

export interface AgentFinding {
  readonly id: string;
  readonly severity: Severity;
  readonly rule: Finding["rule"];
  readonly problem: string;
  readonly issue?: string;
  readonly fix: string;
  readonly link?: string;
}

export interface AgentCheck {
  readonly version: string;
  readonly project: string;
  readonly result: ReleaseResult;
  readonly summary: string;
  readonly dateUsed: string;
  readonly findings: readonly AgentFinding[];
  readonly openRequests: readonly {
    readonly id: string;
    readonly problem: string;
    readonly reason: string;
    readonly askedBy: string;
    readonly askedAt: string;
  }[];
  readonly acceptedExceptions: readonly {
    readonly id: string;
    readonly problem: string;
    readonly reason: string;
    readonly acceptedBy: string;
    readonly acceptedAt: string;
  }[];
  readonly notChecked: readonly { readonly subject: string; readonly reason: string }[];
  /** Says how much was left out of an answer that would have been too large. */
  readonly leftOut?: string;
}

export interface AgentDraft {
  readonly version: string;
  readonly project: string;
  readonly lines: readonly string[];
  readonly page?: { readonly title: string; readonly link: string };
  readonly howToCreatePage?: string;
  readonly notChecked: readonly { readonly subject: string; readonly reason: string }[];
  readonly note: string;
}

export interface AgentRequestAnswer {
  readonly version: string;
  readonly project: string;
  readonly finding: { readonly id: string; readonly problem: string };
  readonly result: ReleaseResult;
  readonly note: string;
}

const MAX_FINDINGS = 500;
const MAX_DECISIONS = 100;
const MAX_NOT_CHECKED = 100;
const MAX_DRAFT_LINES = 500;
const NOTHING_WRITTEN = "Nothing was written.";

export function describeVersionsForAgent(
  list: VersionList,
  notConnectedReason: string,
): AgentVersionList {
  return {
    project: list.projectKey,
    versions: list.versions.map(({ version, result, openFindings }) => ({
      version: version.name,
      ...(version.releaseDate === null ? {} : { releaseDate: version.releaseDate }),
      result,
      openFindings,
    })),
    unreleasedVersions: list.unreleasedCount,
    ...(list.isConfluenceConnected ? {} : { notChecked: notConnectedReason }),
  };
}

export function describeCheckForAgent({ report }: VersionCheck, siteUrl: string): AgentCheck {
  const open = report.findings.filter((finding) => finding.exception === null);
  const requested = open.filter((finding) => finding.request !== null);
  const accepted = report.findings.filter((finding) => finding.exception !== null);
  const leftOut = [
    countLeftOut(open.length, MAX_FINDINGS, "findings"),
    countLeftOut(requested.length, MAX_DECISIONS, "open requests"),
    countLeftOut(accepted.length, MAX_DECISIONS, "accepted exceptions"),
    countLeftOut(report.notChecked.length, MAX_NOT_CHECKED, "entries of what was not checked"),
  ].filter((text) => text !== "");

  return {
    version: report.version.name,
    project: report.projectKey,
    result: report.result,
    summary: report.summary,
    dateUsed: describeDay(report.date),
    findings: open.slice(0, MAX_FINDINGS).map((finding) => describeFinding(finding, siteUrl)),
    openRequests: requested.slice(0, MAX_DECISIONS).flatMap((finding) =>
      describeDecision(finding, finding.request, (decision) => ({
        reason: decision.reason,
        askedBy: describePerson(decision.person),
        askedAt: decision.atIso,
      })),
    ),
    acceptedExceptions: accepted.slice(0, MAX_DECISIONS).flatMap((finding) =>
      describeDecision(finding, finding.exception, (decision) => ({
        reason: decision.reason,
        acceptedBy: describePerson(decision.person),
        acceptedAt: decision.atIso,
      })),
    ),
    notChecked: describeNotChecked(report.notChecked),
    ...(leftOut.length === 0
      ? {}
      : { leftOut: `${leftOut.join(" ")} Open ShipGate in Jira to see all of them.` }),
  };
}

/** A draft to paste. ShipGate never writes release notes itself. */
export function describeDraftForAgent({ report }: VersionCheck, siteUrl: string): AgentDraft {
  const lines = report.missingNotes
    .slice(0, MAX_DRAFT_LINES)
    .map(({ key, summary }) => `- ${key}: ${summary.replace(/\s+/gu, " ").trim()}`);
  return {
    version: report.version.name,
    project: report.projectKey,
    lines,
    ...describeTarget(report, siteUrl),
    notChecked: describeNotChecked(report.notChecked),
    note: `${NOTHING_WRITTEN} ${describeDraftNote(report, lines.length)}`,
  };
}

export function describeRequestForAgent(
  { report }: VersionCheck,
  findingId: string,
): AgentRequestAnswer {
  const id = findingId.trim().toUpperCase();
  const finding = report.findings.find((candidate) => candidate.id.toUpperCase() === id);
  return {
    version: report.version.name,
    project: report.projectKey,
    finding: { id, problem: finding?.message ?? "" },
    result: report.result,
    note: `The request is stored, and the result has not changed. Only a person who administers ${report.projectKey} can accept or decline it, on the ShipGate page of the project.`,
  };
}

function describeFinding(finding: Finding, siteUrl: string): AgentFinding {
  const { id, severity, rule, message, fix, issueKey } = finding;
  const path = findPlaceToFix(finding);
  return {
    id,
    severity,
    rule,
    problem: message,
    ...(issueKey === null ? {} : { issue: issueKey }),
    fix,
    ...(path === null ? {} : { link: `${siteUrl}${path}` }),
  };
}

/** The blocker if there is one, else the page to change, else the issue. */
function findPlaceToFix({ blockerKey, page, issueKey }: Finding): string | null {
  if (blockerKey !== null) {
    return getIssuePath(blockerKey);
  }
  if (page !== null) {
    return getPagePath(page.pageId);
  }
  return issueKey === null ? null : getIssuePath(issueKey);
}

function describeDecision<Details>(
  { id, message }: Finding,
  decision: Decision | null,
  describe: (decision: Decision) => Details,
): (Details & { id: string; problem: string })[] {
  return decision === null ? [] : [{ id, problem: message, ...describe(decision) }];
}

function describePerson({ name, isYou }: Person): string {
  return isYou ? "you" : (name ?? "a person on this site");
}

function describeDay({ day, source }: ReleaseDay): string {
  return source === "release-date"
    ? `today, and ${day}, the release date of the version`
    : `${day}, today`;
}

function describeNotChecked(
  notChecked: readonly NotChecked[],
): { subject: string; reason: string }[] {
  return notChecked.slice(0, MAX_NOT_CHECKED).map(({ subject, reason }) => ({ subject, reason }));
}

function countLeftOut(count: number, limit: number, noun: string): string {
  return count <= limit ? "" : `${String(count - limit)} more ${noun} are not listed.`;
}

/** Where the lines go. Nothing is said about a page when the notes could not be read. */
function describeTarget(
  { notesPages, notChecked, version }: ReleaseReport,
  siteUrl: string,
): Pick<AgentDraft, "page" | "howToCreatePage"> {
  const page = notesPages[0];
  if (page !== undefined) {
    return { page: { title: page.title, link: `${siteUrl}${getPagePath(page.pageId)}` } };
  }
  return notChecked.some(({ subject }) => subject === "Release notes")
    ? {}
    : {
        howToCreatePage: `Create a Confluence page with "${version.name}" in its title and give it the label release-notes.`,
      };
}

function describeDraftNote({ issueCount, notChecked }: ReleaseReport, lineCount: number): string {
  if (issueCount === 0) {
    return "This version has no issues, so there is nothing to draft.";
  }
  if (lineCount === 0) {
    return "No done issue is missing from the release notes.";
  }
  return notChecked.some(({ subject }) => subject === "Release notes")
    ? "The release notes could not be read, so this lists every done issue that needs a note."
    : "Paste the lines into the page yourself.";
}
