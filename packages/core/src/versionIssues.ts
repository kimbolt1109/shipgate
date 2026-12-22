import { readNode, type AdfNode } from "./adf";
import { SourceUnavailableError } from "./errors";
import type { Blocker, VersionIssue } from "./releaseReport";

/**
 * One issue from the JSON of Jira's search. Whatever is missing counts against the release:
 * an issue without a readable status is not done.
 */
export function readVersionIssue(issue: unknown): VersionIssue {
  const source = readNode(issue);
  const key = readText(source?.key);
  if (key === "") {
    throw new SourceUnavailableError("Jira sent an issue without a key. Check the version again.");
  }
  const fields = readNode(source?.fields);
  const status = readNode(fields?.status);
  return {
    key,
    summary: readText(fields?.summary),
    statusName: readText(status?.name),
    isDone: isInDoneCategory(status),
    labels: readItems(fields?.labels).filter((label) => typeof label === "string"),
    blockers: findBlockers(readItems(fields?.issuelinks)),
  };
}

/**
 * A link with `inwardIssue` reads "this issue [type.inward] inwardIssue". A link with
 * `outwardIssue` says that this issue blocks the other one, which is not our concern.
 */
function findBlockers(links: readonly unknown[]): Blocker[] {
  const blockers = new Map<string, Blocker>();
  for (const value of links) {
    const link = readNode(value);
    const other = readNode(link?.inwardIssue);
    const key = readText(other?.key);
    if (key !== "" && isBlockingType(readNode(link?.type))) {
      const status = readNode(readNode(other?.fields)?.status);
      blockers.set(key, { key, isDone: isInDoneCategory(status) });
    }
  }
  return [...blockers.values()];
}

function isBlockingType(type: AdfNode | null): boolean {
  return (
    readText(type?.name).toLowerCase() === "blocks" ||
    readText(type?.inward).toLowerCase().includes("blocked by")
  );
}

/** The category is the same in every language, the name of a status is not. */
function isInDoneCategory(status: AdfNode | null): boolean {
  return readNode(status?.statusCategory)?.key === "done";
}

function readItems(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function readText(value: unknown): string {
  return typeof value === "string" ? value : "";
}
