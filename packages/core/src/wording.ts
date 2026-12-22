import type {
  Finding,
  NotChecked,
  ReleaseDay,
  ReleaseReport,
  ReleaseResult,
} from "./releaseReport";

export const RESULT_LABELS: Readonly<Record<ReleaseResult, string>> = {
  NOT_READY: "Not ready",
  REVIEW: "Review",
  READY: "Ready to ship",
  EMPTY: "Nothing to check",
};

const NOT_EVERYTHING = " Not everything could be checked.";

export function countOf(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? "" : "s"}`;
}

export function joinWords(words: readonly string[], link: "and" | "or" = "and"): string {
  return words.length < 2
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} ${link} ${words.at(-1) ?? ""}`;
}

/** The result in one or two sentences, for the screen and for an agent to quote. */
export function describeResult(
  report: Pick<ReleaseReport, "result" | "findings" | "notChecked" | "date">,
): string {
  const { result, findings, notChecked, date } = report;
  switch (result) {
    case "NOT_READY":
      return describeBlocked(findings, notChecked);
    case "REVIEW":
      return describeReview(findings, notChecked);
    case "READY":
      return describeReady(findings, date);
    case "EMPTY":
      return "This version has no issues, so there was nothing to check.";
  }
}

function describeBlocked(findings: readonly Finding[], notChecked: readonly NotChecked[]): string {
  const open = findings.filter((finding) => finding.exception === null);
  const blockCount = open.filter((finding) => finding.severity === "BLOCK").length;
  const warnCount = open.length - blockCount;
  const blocks = `${countOf(blockCount, "thing")} ${blockCount === 1 ? "blocks" : "block"}`;
  const more =
    warnCount === 0
      ? ""
      : `, and ${String(warnCount)} more ${warnCount === 1 ? "needs" : "need"} a look`;
  return `${blocks} this release${more}.${notChecked.length === 0 ? "" : NOT_EVERYTHING}`;
}

function describeReview(findings: readonly Finding[], notChecked: readonly NotChecked[]): string {
  const openCount = findings.filter((finding) => finding.exception === null).length;
  if (openCount === 0) {
    return "Nothing that ShipGate checked blocks this release, but it could not check everything.";
  }
  const things = `${countOf(openCount, "thing")} ${openCount === 1 ? "needs" : "need"}`;
  const sentence = `Nothing blocks this release, but ${things} a look.`;
  return `${sentence}${notChecked.length === 0 ? "" : NOT_EVERYTHING}`;
}

/** Only reached with nothing open, so every finding left is an accepted one. */
function describeReady(findings: readonly Finding[], { day, source }: ReleaseDay): string {
  const acceptedCount = findings.length;
  const when = source === "today" ? `on ${day}` : `today or on ${day}`;
  return acceptedCount === 0
    ? `Every issue is done, the release notes are complete, and no freeze applies ${when}.`
    : `Nothing is open. ${countOf(acceptedCount, "exception")} ${acceptedCount === 1 ? "was" : "were"} accepted.`;
}
