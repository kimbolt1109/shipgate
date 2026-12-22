import { describe, expect, it } from "vitest";

import { evaluateRelease } from "./releaseEvaluator";
import type {
  Decision,
  Finding,
  ReleaseFacts,
  ReleaseReport,
  SitePage,
  VersionIssue,
} from "./releaseReport";

const VERSION = { id: "10100", name: "1.4.0", releaseDate: null };
const NOTES_PAGE = { pageId: "1", title: "Release notes 1.4.0" };
const FREEZE_PAGE = { pageId: "9", title: "Release freezes" };

const issue = (key: string, changes: Partial<VersionIssue> = {}): VersionIssue => ({
  key,
  summary: `Summary of ${key}`,
  statusName: "Done",
  isDone: true,
  labels: [],
  blockers: [],
  ...changes,
});
const open = (key: string) => issue(key, { isDone: false, statusName: "In Progress" });
const blockedBy = (key: string, blockerKey: string, isDone = false) =>
  issue(key, { blockers: [{ key: blockerKey, isDone }] });

const sitePage = (reference: typeof NOTES_PAGE, ...lines: string[]): SitePage => ({
  ...reference,
  body: {
    type: "doc",
    content: lines.map((line) => ({ type: "paragraph", content: [{ type: "text", text: line }] })),
  },
});
const notesOf = (...keys: string[]) => ({
  isRead: true as const,
  pages: [sitePage(NOTES_PAGE, keys.join(" "))],
});
const freezesOf = (...lines: string[]) => ({
  isRead: true as const,
  pages: [sitePage(FREEZE_PAGE, ...lines)],
});
const NO_PAGES = { isRead: true as const, pages: [] };
const UNREAD = { isRead: false as const, reason: "Confluence is not connected." };

const facts = (changes: Partial<ReleaseFacts> = {}): ReleaseFacts => ({
  projectKey: "SHOP",
  version: VERSION,
  today: "2026-12-22",
  issues: [issue("SHOP-1")],
  hasMoreIssues: false,
  notes: notesOf("SHOP-1"),
  freezes: NO_PAGES,
  ...changes,
});
const check = (changes: Partial<ReleaseFacts> = {}): ReleaseReport =>
  evaluateRelease(facts(changes));

const accept = (finding: Finding | undefined): Decision => ({
  findingKey: finding?.key ?? "",
  reason: "Agreed with the product owner",
  person: { name: "Kim", isYou: false },
  atIso: "2026-12-22T09:00:00.000Z",
});
const rulesOf = (report: ReleaseReport) => report.findings.map((finding) => finding.rule);

const found = (
  rule: Finding["rule"],
  severity: Finding["severity"],
  target: string,
  rest: Pick<Finding, "message" | "fix"> & Partial<Finding>,
): Finding => ({
  id: expect.stringMatching(/^R-[0-9A-F]{7}$/u) as string,
  key: `10100|${rule}|${target}`,
  rule,
  severity,
  issueKey: null,
  blockerKey: null,
  page: null,
  canBeAccepted: true,
  request: null,
  exception: null,
  ...rest,
});

describe("the rules", () => {
  it("reports an issue that is not done", () => {
    const report = check({ issues: [open("SHOP-12")], notes: notesOf() });

    expect(report.findings).toEqual([
      found("UNFINISHED_ISSUE", "BLOCK", "SHOP-12", {
        issueKey: "SHOP-12",
        message: "SHOP-12 is not done (In Progress).",
        fix: "Finish SHOP-12, or move it to another version.",
      }),
    ]);
  });

  it("leaves the status out of the message when Jira gave none", () => {
    const report = check({
      issues: [issue("SHOP-12", { isDone: false, statusName: "" })],
      notes: notesOf(),
    });

    expect(report.findings[0]?.message).toBe("SHOP-12 is not done.");
  });

  it("reports an open blocker by its key only", () => {
    const report = check({
      issues: [blockedBy("SHOP-4", "SHOP-5")],
      notes: notesOf("SHOP-4"),
    });

    expect(report.findings).toEqual([
      found("OPEN_BLOCKER", "BLOCK", "SHOP-4<SHOP-5", {
        issueKey: "SHOP-4",
        blockerKey: "SHOP-5",
        message: "SHOP-4 is blocked by SHOP-5, which is not done.",
        fix: "Finish SHOP-5 first, or remove the link if it no longer blocks SHOP-4.",
      }),
    ]);
  });

  it("reports a blocker of another project, and not one that is done", () => {
    const notes = notesOf("SHOP-1");

    expect(rulesOf(check({ issues: [blockedBy("SHOP-1", "PAY-9")], notes }))).toEqual([
      "OPEN_BLOCKER",
    ]);
    expect(check({ issues: [blockedBy("SHOP-1", "SHOP-5", true)], notes }).findings).toEqual([]);
  });

  it("does not report a blocker twice that is in this version", () => {
    const report = check({ issues: [blockedBy("SHOP-1", "SHOP-2"), open("SHOP-2")] });

    expect(rulesOf(report)).toEqual(["UNFINISHED_ISSUE"]);
  });

  it("reports a freeze on the day that counts", () => {
    const report = check({
      version: { ...VERSION, releaseDate: "2027-01-21" },
      freezes: freezesOf("2027-01-21 to 2027-01-28: Winter sale"),
    });

    expect(report.findings).toEqual([
      found("FREEZE", "BLOCK", "9/2027-01-21/2027-01-28", {
        page: FREEZE_PAGE,
        message: "2027-01-21 is in a release freeze, 2027-01-21 to 2027-01-28: Winter sale.",
        fix: 'Ship after 2027-01-28. If the dates are wrong, change them on the page "Release freezes".',
        canBeAccepted: false,
      }),
    ]);
  });

  it("names a freeze without a reason by its dates alone", () => {
    const report = check({ freezes: freezesOf("2026-12-22 to 2026-12-23") });

    expect(report.findings[0]?.message).toBe(
      "2026-12-22 is in a release freeze, 2026-12-22 to 2026-12-23.",
    );
  });

  it.each([
    ["2026-12-21", []],
    ["2026-12-22", ["FREEZE"]],
    ["2026-12-24", ["FREEZE"]],
    ["2026-12-25", []],
  ])("includes both ends of a window: %s", (today, rules) => {
    const report = check({ today, freezes: freezesOf("2026-12-22 to 2026-12-24") });

    expect(rulesOf(report)).toEqual(rules);
  });

  it("counts the same dates written twice as one freeze", () => {
    const report = check({
      freezes: freezesOf("2026-12-22 to 2026-12-24 Sale", "2026-12-22 to 2026-12-24 Audit"),
    });

    expect(rulesOf(report)).toEqual(["FREEZE"]);
  });

  it("reports a done issue the notes do not mention", () => {
    const report = check({ issues: [issue("SHOP-2")], notes: notesOf() });

    expect(report.findings).toEqual([
      found("MISSING_NOTE", "WARN", "SHOP-2", {
        issueKey: "SHOP-2",
        page: NOTES_PAGE,
        message: "SHOP-2 is done, but the release notes do not mention it.",
        fix: 'Add SHOP-2 to the page "Release notes 1.4.0", or give the issue the label no-release-note.',
      }),
    ]);
    expect(report.missingNotes).toEqual([{ key: "SHOP-2", summary: "Summary of SHOP-2" }]);
    expect(report.notesPages).toEqual([NOTES_PAGE]);
  });

  it("asks for no note on an issue with the exempt label", () => {
    const report = check({
      issues: [issue("SHOP-2", { labels: ["no-release-note"] })],
      notes: notesOf(),
    });

    expect(report.findings).toEqual([]);
    expect(report.missingNotes).toEqual([]);
  });

  it("reports a mentioned issue that is not in the version", () => {
    const report = check({ notes: notesOf("SHOP-1", "SHOP-9", "PAY-3") });

    expect(report.findings).toEqual([
      found("NOTE_WITHOUT_ISSUE", "WARN", "SHOP-9", {
        issueKey: "SHOP-9",
        page: NOTES_PAGE,
        message: "The release notes mention SHOP-9, which is not in this version.",
        fix: 'Add SHOP-9 to this version, or take it out of the page "Release notes 1.4.0".',
      }),
    ]);
  });

  it("reports a missing notes page once, and no missing notes on it", () => {
    const report = check({ issues: [issue("SHOP-1"), issue("SHOP-2")], notes: NO_PAGES });

    expect(report.findings).toEqual([
      found("NO_NOTES", "WARN", "notes", {
        message: "No release notes page was found for 1.4.0.",
        fix: 'Create a Confluence page with "1.4.0" in its title and give it the label release-notes.',
      }),
    ]);
    expect(report.missingNotes.map(({ key }) => key)).toEqual(["SHOP-1", "SHOP-2"]);
    expect(report.notesPages).toEqual([]);
  });

  it("asks for no page when no issue needs a note", () => {
    const exempt = issue("SHOP-1", { labels: ["no-release-note"] });

    expect(check({ issues: [exempt], notes: NO_PAGES }).result).toBe("READY");
    expect(rulesOf(check({ issues: [exempt, issue("SHOP-2")], notes: NO_PAGES }))).toEqual([
      "NO_NOTES",
    ]);
  });
});

describe("the day that counts", () => {
  it.each([
    [null, "2026-12-22", "today"],
    ["2026-12-01", "2026-12-22", "today"],
    ["2026-12-22", "2026-12-22", "today"],
    ["2027-01-05", "2027-01-05", "release-date"],
  ])("with release date %s is %s", (releaseDate, day, source) => {
    expect(check({ version: { ...VERSION, releaseDate } }).date).toEqual({ day, source });
  });

  it("does not hide a freeze that is on today", () => {
    const report = check({
      version: { ...VERSION, releaseDate: "2027-01-10" },
      freezes: freezesOf("2026-12-20 to 2027-01-02, winter break"),
    });

    expect(report.result).toBe("NOT_READY");
    expect(report.findings.map(({ message }) => message)).toEqual([
      "2026-12-22 is in a release freeze, 2026-12-20 to 2027-01-02: winter break.",
    ]);
  });

  it("is named first when one freeze covers today as well", () => {
    const report = check({
      version: { ...VERSION, releaseDate: "2026-12-30" },
      freezes: freezesOf("2026-12-20 to 2027-01-02"),
    });

    expect(report.findings.map(({ message }) => message)).toEqual([
      "2026-12-30 is in a release freeze, 2026-12-20 to 2027-01-02.",
    ]);
  });
});

describe("the result", () => {
  it("is ready when nothing is open", () => {
    const report = check();

    expect(report).toEqual({
      projectKey: "SHOP",
      version: VERSION,
      result: "READY",
      summary:
        "Every issue is done, the release notes are complete, and no freeze applies on 2026-12-22.",
      date: { day: "2026-12-22", source: "today" },
      issueCount: 1,
      findings: [],
      notChecked: [],
      missingNotes: [],
      notesPages: [NOTES_PAGE],
      freezePages: [],
    });
  });

  it("is not ready while anything blocks", () => {
    const report = check({ issues: [open("SHOP-1"), issue("SHOP-2")] });

    expect(report.result).toBe("NOT_READY");
    expect(report.summary).toBe("1 thing blocks this release, and 1 more needs a look.");
  });

  it("asks for a review when only warnings are open", () => {
    const report = check({ notes: NO_PAGES });

    expect(report.result).toBe("REVIEW");
    expect(report.summary).toBe("Nothing blocks this release, but 1 thing needs a look.");
  });

  it("asks for a review when something was not checked", () => {
    const report = check({ notes: UNREAD });

    expect(report.result).toBe("REVIEW");
    expect(report.summary).toBe(
      "Nothing that ShipGate checked blocks this release, but it could not check everything.",
    );
  });

  it("is empty without issues, also during a freeze", () => {
    const report = check({ issues: [], freezes: freezesOf("2026-12-01 to 2026-12-31") });

    expect(report.result).toBe("EMPTY");
    expect(report.findings).toEqual([]);
    expect(report.summary).toBe("This version has no issues, so there was nothing to check.");
    expect(report.freezePages).toEqual([FREEZE_PAGE]);
  });
});

describe("what was not checked", () => {
  it("is never a pass when the version holds more than the issues read", () => {
    const report = check({ hasMoreIssues: true, notes: notesOf("SHOP-1", "SHOP-900") });

    expect(report.result).toBe("REVIEW");
    expect(report.findings).toEqual([]);
    expect(report.notChecked).toEqual([
      {
        subject: "Issues after the first 500",
        reason: "ShipGate reads 500 issues of a version, and this one has more.",
        page: null,
      },
    ]);
  });

  it("names Confluence when it was not read, and judges no notes and no freezes", () => {
    const report = check({ issues: [issue("SHOP-2")], notes: UNREAD, freezes: UNREAD });

    expect(report.findings).toEqual([]);
    expect(report.notChecked).toEqual([
      { subject: "Release notes", reason: UNREAD.reason, page: null },
      { subject: "Release freezes", reason: UNREAD.reason, page: null },
    ]);
    expect(report.missingNotes).toEqual([{ key: "SHOP-2", summary: "Summary of SHOP-2" }]);
    expect([report.notesPages, report.freezePages]).toEqual([[], []]);
  });

  it("never calls a version ready when a freeze page could not be read", () => {
    for (const line of ["24 Dec 2026 to 2 Jan 2027: holidays", "Agreed in the team chat"]) {
      const report = check({ freezes: freezesOf(line) });

      expect(report.result).toBe("REVIEW");
      expect(report.notChecked[0]?.subject).toBe('Page "Release freezes"');
    }
  });

  it("lists every problem of a freeze page", () => {
    const report = check({ freezes: freezesOf("2026-12-24 Winter sale") });

    expect(report.result).toBe("REVIEW");
    expect(report.notChecked).toEqual([
      {
        subject: 'Page "Release freezes"',
        reason:
          '"2026-12-24 Winter sale" has one date. Write the first and the last day, such as 2026-12-24 to 2027-01-02.',
        page: FREEZE_PAGE,
      },
    ]);
  });
});

describe("requests and exceptions", () => {
  const input = { issues: [open("SHOP-1"), issue("SHOP-2"), issue("SHOP-3")] };
  const [unfinished, missing, secondMissing] = check(input).findings;

  it("keeps an accepted finding in the list and out of the result", () => {
    const report = check({ ...input, exceptions: [accept(unfinished)] });

    expect(report.result).toBe("REVIEW");
    expect(report.findings).toHaveLength(3);
    expect(report.findings[0]?.exception).toEqual(accept(unfinished));
  });

  it("is ready once everything open was accepted, and says how much that was", () => {
    const both = check({
      exceptions: [accept(missing)],
      issues: [issue("SHOP-2")],
      notes: notesOf(),
    });
    const all = check({
      ...input,
      exceptions: [unfinished, missing, secondMissing].map(accept),
    });

    expect(both.summary).toBe("Nothing is open. 1 exception was accepted.");
    expect(all.result).toBe("READY");
    expect(all.summary).toBe("Nothing is open. 3 exceptions were accepted.");
  });

  it("leaves an accepted note out of the draft", () => {
    const report = check({ ...input, exceptions: [accept(missing)] });

    expect(report.missingNotes.map(({ key }) => key)).toEqual(["SHOP-3"]);
  });

  it("shows a request and changes nothing by it", () => {
    const report = check({ ...input, requests: [accept(unfinished)] });

    expect(report.result).toBe("NOT_READY");
    expect(report.summary).toBe(check(input).summary);
    expect(report.findings[0]?.request).toEqual(accept(unfinished));
    expect(report.findings[0]?.exception).toBeNull();
  });

  it("ignores an exception and a request for a freeze", () => {
    const freezes = freezesOf("2026-12-01 to 2026-12-31");
    const [freeze] = check({ freezes }).findings;
    const report = check({ freezes, requests: [accept(freeze)], exceptions: [accept(freeze)] });

    expect(report.result).toBe("NOT_READY");
    expect(report.findings[0]).toMatchObject({ request: null, exception: null });
  });
});

describe("ids and order", () => {
  const issues = [open("SHOP-10"), open("SHOP-9"), blockedBy("SHOP-2", "PAY-1"), issue("SHOP-30")];
  const ids = (report: ReleaseReport) => report.findings.map(({ id }) => id);

  it("sorts what blocks first, then by rule, then by issue number", () => {
    const report = check({
      issues,
      notes: notesOf("SHOP-50", "SHOP-40"),
      freezes: freezesOf("2026-12-22 to 2026-12-23"),
    });

    expect(report.findings.map(({ rule, issueKey }) => [rule, issueKey])).toEqual([
      ["UNFINISHED_ISSUE", "SHOP-9"],
      ["UNFINISHED_ISSUE", "SHOP-10"],
      ["OPEN_BLOCKER", "SHOP-2"],
      ["FREEZE", null],
      ["MISSING_NOTE", "SHOP-2"],
      ["MISSING_NOTE", "SHOP-30"],
      ["NOTE_WITHOUT_ISSUE", "SHOP-40"],
      ["NOTE_WITHOUT_ISSUE", "SHOP-50"],
    ]);
  });

  it("gives the same ids on a second run and for another order of issues", () => {
    const first = ids(check({ issues }));

    expect(ids(check({ issues }))).toEqual(first);
    expect(ids(check({ issues: [...issues].reverse() }))).toEqual(first);
    expect(new Set(first).size).toBe(first.length);
  });

  it("gives another version other ids", () => {
    const first = ids(check({ issues }));
    const other = ids(check({ issues, version: { ...VERSION, id: "10101" } }));

    expect(other).toHaveLength(first.length);
    expect(other.filter((id) => first.includes(id))).toEqual([]);
  });

  it("derives the id from the key by FNV-1a", () => {
    const [finding] = check({ issues: [open("SHOP-12")] }).findings;

    expect(finding?.key).toBe("10100|UNFINISHED_ISSUE|SHOP-12");
    expect(finding?.id).toBe("R-B0E1B84");
  });

  it("leaves what it was given as it was", () => {
    const freeze = <T>(value: T): T => {
      if (typeof value === "object" && value !== null) {
        Object.values(value).forEach(freeze);
        Object.freeze(value);
      }
      return value;
    };
    const given = freeze(
      facts({ issues: [...issues], freezes: freezesOf("2026-12-22 to 2026-12-23") }),
    );

    expect(() => evaluateRelease(given)).not.toThrow();
    expect(given.issues.map(({ key }) => key)).toEqual(issues.map(({ key }) => key));
  });
});
