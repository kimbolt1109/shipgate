import { describe, expect, it } from "vitest";

import type { Finding, NotChecked, ReleaseResult, Severity } from "./releaseReport";
import { countOf, describeResult, joinWords, RESULT_LABELS } from "./wording";

const finding = (severity: Severity, isAccepted = false): Finding => ({
  id: "R-0000000",
  key: "1|UNFINISHED_ISSUE|SHOP-1",
  rule: "UNFINISHED_ISSUE",
  severity,
  issueKey: "SHOP-1",
  blockerKey: null,
  page: null,
  message: "",
  fix: "",
  canBeAccepted: true,
  request: null,
  exception: isAccepted
    ? { findingKey: "", reason: "", person: { name: null, isYou: false }, atIso: "" }
    : null,
});
const UNREAD: NotChecked = { subject: "Release notes", reason: "", page: null };

const describeCase = (
  result: ReleaseResult,
  findings: Finding[] = [],
  notChecked: NotChecked[] = [],
) =>
  describeResult({
    result,
    findings,
    notChecked,
    date: { day: "2026-12-22", source: "today" },
  });

const block = finding("BLOCK");
const warn = finding("WARN");
const accepted = finding("WARN", true);

describe("describeResult", () => {
  it.each([
    [[block], "1 thing blocks this release."],
    [[block, block], "2 things block this release."],
    [[block, block, warn], "2 things block this release, and 1 more needs a look."],
    [[block, block, warn, warn], "2 things block this release, and 2 more need a look."],
    [[block, warn], "1 thing blocks this release, and 1 more needs a look."],
    [[block, accepted, finding("BLOCK", true)], "1 thing blocks this release."],
  ])("counts what blocks (%#)", (findings, sentence) => {
    expect(describeCase("NOT_READY", findings)).toBe(sentence);
  });

  it("counts what needs a look", () => {
    expect(describeCase("REVIEW", [warn, accepted])).toBe(
      "Nothing blocks this release, but 1 thing needs a look.",
    );
    expect(describeCase("REVIEW", [warn, warn])).toBe(
      "Nothing blocks this release, but 2 things need a look.",
    );
  });

  it("says when not everything was checked", () => {
    expect(describeCase("NOT_READY", [block], [UNREAD])).toBe(
      "1 thing blocks this release. Not everything could be checked.",
    );
    expect(describeCase("REVIEW", [warn], [UNREAD])).toBe(
      "Nothing blocks this release, but 1 thing needs a look. Not everything could be checked.",
    );
    expect(describeCase("REVIEW", [accepted], [UNREAD])).toBe(
      "Nothing that ShipGate checked blocks this release, but it could not check everything.",
    );
  });

  it("describes a pass, plain and with accepted exceptions", () => {
    expect(describeCase("READY")).toBe(
      "Every issue is done, the release notes are complete, and no freeze applies on 2026-12-22.",
    );
    expect(describeCase("READY", [accepted])).toBe("Nothing is open. 1 exception was accepted.");
    expect(describeCase("READY", [accepted, accepted])).toBe(
      "Nothing is open. 2 exceptions were accepted.",
    );
  });

  it("covers today as well when the version has a day ahead", () => {
    const date = { day: "2027-01-10", source: "release-date" } as const;

    expect(describeResult({ result: "READY", findings: [], notChecked: [], date })).toBe(
      "Every issue is done, the release notes are complete, and no freeze applies today or on 2027-01-10.",
    );
  });

  it("does not word an empty version like a pass", () => {
    expect(describeCase("EMPTY")).toBe(
      "This version has no issues, so there was nothing to check.",
    );
  });
});

describe("words", () => {
  it("labels every result", () => {
    expect(RESULT_LABELS).toEqual({
      NOT_READY: "Not ready",
      REVIEW: "Review",
      READY: "Ready to ship",
      EMPTY: "Nothing to check",
    });
  });

  it("counts a noun", () => {
    expect([countOf(0, "issue"), countOf(1, "issue"), countOf(2, "issue")]).toEqual([
      "0 issues",
      "1 issue",
      "2 issues",
    ]);
  });

  it("joins words as people write a list", () => {
    expect(joinWords([])).toBe("");
    expect(joinWords(["a"])).toBe("a");
    expect(joinWords(["a", "b"])).toBe("a and b");
    expect(joinWords(["a", "b", "c"], "or")).toBe("a, b or c");
  });
});
