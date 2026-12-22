import { readFreezePage } from "./freezePages";
import { findReleaseNotes, type ReleaseNotes } from "./releaseNotes";
import {
  MAX_ISSUES,
  type Decision,
  type Finding,
  type FreezePage,
  type IssueReference,
  type NotChecked,
  type ReleaseDay,
  type ReleaseFacts,
  type ReleaseReport,
  type ReleaseResult,
  type RuleCode,
  type Severity,
  type Version,
  type VersionIssue,
} from "./releaseReport";
import { describeResult } from "./wording";

/** What a rule finds, before it gets an id and the decisions people made about it. */
interface Draft extends Pick<Finding, "rule" | "message" | "fix"> {
  /** With the version and the rule, what makes the finding the same one on the next check. */
  readonly target: string;
  readonly issueKey?: string;
  readonly blockerKey?: string;
  readonly page?: Finding["page"];
}

/** In the order findings are listed: what blocks comes first. */
const RULES: Readonly<Record<RuleCode, { readonly severity: Severity; readonly rank: number }>> = {
  UNFINISHED_ISSUE: { severity: "BLOCK", rank: 0 },
  OPEN_BLOCKER: { severity: "BLOCK", rank: 1 },
  FREEZE: { severity: "BLOCK", rank: 2 },
  MISSING_NOTE: { severity: "WARN", rank: 3 },
  NOTE_WITHOUT_ISSUE: { severity: "WARN", rank: 4 },
  NO_NOTES: { severity: "WARN", rank: 5 },
};

const EXEMPT_LABEL = "no-release-note";

/**
 * Judges one version by fixed rules. The same facts always give the same report: no clock, no
 * network and no model takes part, and the facts are left as they are.
 */
export function evaluateRelease(facts: ReleaseFacts): ReleaseReport {
  const { projectKey, version, issues } = facts;
  const date = pickReleaseDay(version, facts.today);
  const notes = facts.notes.isRead
    ? findReleaseNotes(facts.notes.pages, version.name, projectKey)
    : null;
  const freezePages = facts.freezes.isRead ? facts.freezes.pages.map(readFreezePage) : [];
  const unmentioned = issues.filter(
    (issue) => issue.isDone && !isExempt(issue) && notes?.mentions.has(issue.key) !== true,
  );

  const drafts =
    issues.length === 0
      ? []
      : [
          ...findUnfinishedIssues(issues),
          ...findOpenBlockers(issues),
          ...findFreezes(freezePages, [date.day, facts.today]),
          ...findMissingNotes(unmentioned, notes),
          ...findNotesWithoutIssue(facts, notes),
          ...findMissingNotesPage(facts, notes),
        ];
  const findings = addDecisions(drafts, facts).sort(compareFindings);
  const notChecked = listNotChecked(facts, freezePages);
  const result = decideResult(issues.length, findings, notChecked);

  return {
    projectKey,
    version,
    result,
    summary: describeResult({ result, findings, notChecked, date }),
    date,
    issueCount: issues.length,
    findings,
    notChecked,
    missingNotes: listMissingNotes(unmentioned, facts),
    notesPages: notes?.pages ?? [],
    freezePages: freezePages.map(({ page }) => page),
  };
}

/** The planned day as long as it is ahead. Without one, the version would ship today. */
function pickReleaseDay({ releaseDate }: Version, today: string): ReleaseDay {
  return releaseDate !== null && releaseDate > today
    ? { day: releaseDate, source: "release-date" }
    : { day: today, source: "today" };
}

function findUnfinishedIssues(issues: readonly VersionIssue[]): Draft[] {
  return issues
    .filter((issue) => !issue.isDone)
    .map(({ key, statusName }) => ({
      rule: "UNFINISHED_ISSUE",
      target: key,
      issueKey: key,
      message: `${key} is not done${statusName === "" ? "" : ` (${statusName})`}.`,
      fix: `Finish ${key}, or move it to another version.`,
    }));
}

/** Blockers inside the version are left out: they are already reported as unfinished. */
function findOpenBlockers(issues: readonly VersionIssue[]): Draft[] {
  const inVersion = new Set(issues.map((issue) => issue.key));
  return issues.flatMap(({ key, blockers }) =>
    blockers
      .filter((blocker) => !blocker.isDone && !inVersion.has(blocker.key))
      .map((blocker) => ({
        rule: "OPEN_BLOCKER",
        target: `${key}<${blocker.key}`,
        issueKey: key,
        blockerKey: blocker.key,
        message: `${key} is blocked by ${blocker.key}, which is not done.`,
        fix: `Finish ${blocker.key} first, or remove the link if it no longer blocks ${key}.`,
      })),
  );
}

/** Today counts even with a planned day ahead, because whoever asks may be about to ship. */
function findFreezes(freezePages: readonly FreezePage[], days: readonly string[]): Draft[] {
  const drafts = freezePages
    .flatMap(({ windows }) => windows)
    .flatMap(({ page, firstDay, lastDay, reason }): Draft[] => {
      const day = days.find((candidate) => firstDay <= candidate && candidate <= lastDay);
      if (day === undefined) {
        return [];
      }
      const why = reason === "" ? "" : `: ${reason}`;
      return [
        {
          rule: "FREEZE",
          target: `${page.pageId}/${firstDay}/${lastDay}`,
          page,
          message: `${day} is in a release freeze, ${firstDay} to ${lastDay}${why}.`,
          fix: `Ship after ${lastDay}. If the dates are wrong, change them on the page "${page.title}".`,
        },
      ];
    });
  // The same dates twice on one page are one freeze, and must not share an id as two findings.
  return [...new Map(drafts.map((draft) => [draft.target, draft])).values()];
}

/** Without a notes page there is nothing to add to, so NO_NOTES speaks for all of them. */
function findMissingNotes(
  unmentioned: readonly VersionIssue[],
  notes: ReleaseNotes | null,
): Draft[] {
  const page = notes?.pages[0];
  if (page === undefined) {
    return [];
  }
  return unmentioned.map(({ key }) => ({
    rule: "MISSING_NOTE",
    target: key,
    issueKey: key,
    page,
    message: `${key} is done, but the release notes do not mention it.`,
    fix: `Add ${key} to the page "${page.title}", or give the issue the label ${EXEMPT_LABEL}.`,
  }));
}

/** Left out when not every issue was read: the mentioned one may be among the rest. */
function findNotesWithoutIssue(facts: ReleaseFacts, notes: ReleaseNotes | null): Draft[] {
  if (notes === null || facts.hasMoreIssues) {
    return [];
  }
  const inVersion = new Set(facts.issues.map((issue) => issue.key));
  return [...notes.mentions]
    .filter(([key]) => !inVersion.has(key))
    .map(([key, page]) => ({
      rule: "NOTE_WITHOUT_ISSUE",
      target: key,
      issueKey: key,
      page,
      message: `The release notes mention ${key}, which is not in this version.`,
      fix: `Add ${key} to this version, or take it out of the page "${page.title}".`,
    }));
}

/** Left out when no issue needs a note, because nobody would write such a page. */
function findMissingNotesPage(
  { version: { name }, issues }: ReleaseFacts,
  notes: ReleaseNotes | null,
): Draft[] {
  if (notes === null || notes.pages.length > 0 || issues.every(isExempt)) {
    return [];
  }
  return [
    {
      rule: "NO_NOTES",
      target: "notes",
      message: `No release notes page was found for ${name}.`,
      fix: `Create a Confluence page with "${name}" in its title and give it the label release-notes.`,
    },
  ];
}

function addDecisions(drafts: readonly Draft[], facts: ReleaseFacts): Finding[] {
  const requests = indexByFinding(facts.requests);
  const exceptions = indexByFinding(facts.exceptions);
  return drafts.map(({ rule, target, issueKey, blockerKey, page, message, fix }) => {
    const key = createFindingKey(facts.version, rule, target);
    const canBeAccepted = rule !== "FREEZE";
    return {
      id: createFindingId(key),
      key,
      rule,
      severity: RULES[rule].severity,
      issueKey: issueKey ?? null,
      blockerKey: blockerKey ?? null,
      page: page ?? null,
      message,
      fix,
      canBeAccepted,
      request: (canBeAccepted ? requests.get(key) : undefined) ?? null,
      exception: (canBeAccepted ? exceptions.get(key) : undefined) ?? null,
    };
  });
}

function indexByFinding(decisions: readonly Decision[] = []): ReadonlyMap<string, Decision> {
  return new Map(decisions.map((decision) => [decision.findingKey, decision]));
}

function createFindingKey({ id }: Version, rule: RuleCode, target: string): string {
  return `${id}|${rule}|${target}`;
}

/** FNV-1a: short enough to say aloud, and the same for the same key on every run. */
function createFindingId(key: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    hash = Math.imul(hash ^ key.charCodeAt(index), 0x01000193);
  }
  return `R-${(hash >>> 0).toString(16).padStart(8, "0").slice(0, 7).toUpperCase()}`;
}

function compareFindings(a: Finding, b: Finding): number {
  return (
    RULES[a.rule].rank - RULES[b.rule].rank ||
    compareByNumber(a.issueKey ?? "", b.issueKey ?? "") ||
    compareByNumber(a.blockerKey ?? "", b.blockerKey ?? "") ||
    compareByNumber(a.key, b.key)
  );
}

/** SHOP-9 comes before SHOP-10. */
function compareByNumber(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true });
}

function listNotChecked(facts: ReleaseFacts, freezePages: readonly FreezePage[]): NotChecked[] {
  const { hasMoreIssues, notes, freezes } = facts;
  const limit = String(MAX_ISSUES);
  const unreadIssues = {
    subject: `Issues after the first ${limit}`,
    reason: `ShipGate reads ${limit} issues of a version, and this one has more.`,
    page: null,
  };
  return [
    ...(hasMoreIssues ? [unreadIssues] : []),
    ...(notes.isRead ? [] : [{ subject: "Release notes", reason: notes.reason, page: null }]),
    ...(freezes.isRead ? [] : [{ subject: "Release freezes", reason: freezes.reason, page: null }]),
    ...freezePages.flatMap(({ page, problems }) =>
      problems.map((reason) => ({ subject: `Page "${page.title}"`, reason, page })),
    ),
  ];
}

function decideResult(
  issueCount: number,
  findings: readonly Finding[],
  notChecked: readonly NotChecked[],
): ReleaseResult {
  if (issueCount === 0) {
    return "EMPTY";
  }
  const open = findings.filter((finding) => finding.exception === null);
  if (open.some((finding) => finding.severity === "BLOCK")) {
    return "NOT_READY";
  }
  return open.length > 0 || notChecked.length > 0 ? "REVIEW" : "READY";
}

/** What a draft of the notes still has to say, whether or not there is a page to say it on. */
function listMissingNotes(
  unmentioned: readonly VersionIssue[],
  facts: ReleaseFacts,
): IssueReference[] {
  const accepted = indexByFinding(facts.exceptions);
  return unmentioned
    .filter(({ key }) => !accepted.has(createFindingKey(facts.version, "MISSING_NOTE", key)))
    .map(({ key, summary }) => ({ key, summary }))
    .sort((a, b) => compareByNumber(a.key, b.key));
}

function isExempt({ labels }: VersionIssue): boolean {
  return labels.some((label) => label.toLowerCase() === EXEMPT_LABEL);
}
