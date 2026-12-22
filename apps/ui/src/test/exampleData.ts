import {
  evaluateRelease,
  type PracticeData,
  type ReleaseFacts,
  type SitePage,
  type VersionCheck,
  type VersionIssue,
  type VersionList,
  type VersionSummary,
} from "@shipgate/core";

export function createIssue(key: string, change: Partial<VersionIssue> = {}): VersionIssue {
  return {
    key,
    summary: `Work of ${key}`,
    statusName: "Done",
    isDone: true,
    labels: [],
    blockers: [],
    ...change,
  };
}

export function createPage(pageId: string, title: string, text: string): SitePage {
  return {
    pageId,
    title,
    body: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    },
  };
}

export const NOTES_PAGE = createPage("77", "Release notes 1.4.0", "SHOP-1 SHOP-3 SHOP-4");

/**
 * What the app answers for version 1.4.0, judged by the real rules. As it stands, SHOP-3 is not
 * done, SHOP-4 is blocked by SHOP-5 and the notes leave out SHOP-2.
 */
export function createCheck(
  facts: Partial<ReleaseFacts> = {},
  answer: Partial<VersionCheck> = {},
): VersionCheck {
  return {
    report: evaluateRelease({
      projectKey: "SHOP",
      version: { id: "10", name: "1.4.0", releaseDate: null },
      today: "2026-12-22",
      issues: [
        createIssue("SHOP-1"),
        createIssue("SHOP-2"),
        createIssue("SHOP-3", { isDone: false, statusName: "In Progress" }),
        createIssue("SHOP-4", { blockers: [{ key: "SHOP-5", isDone: false }] }),
      ],
      hasMoreIssues: false,
      notes: { isRead: true, pages: [NOTES_PAGE] },
      freezes: { isRead: true, pages: [] },
      ...facts,
    }),
    isConfluenceConnected: true,
    canDecide: true,
    checkedAtIso: "2026-12-22T09:00:00.000Z",
    ...answer,
  };
}

/** The facts of a version with nothing left to do. */
export const ALL_DONE: Partial<ReleaseFacts> = {
  issues: [createIssue("SHOP-1")],
  notes: { isRead: true, pages: [createPage("77", "Release notes 1.4.0", "SHOP-1")] },
};

export function createSummary(
  id: string,
  name: string,
  change: Partial<Omit<VersionSummary, "version">> = {},
): VersionSummary {
  return {
    version: { id, name, releaseDate: null },
    result: "NOT_READY",
    openFindings: 3,
    ...change,
  };
}

export function createList(change: Partial<VersionList> = {}): VersionList {
  const versions = change.versions ?? [createSummary("10", "1.4.0")];
  return {
    projectKey: "SHOP",
    projectName: "Shop",
    versions,
    unreleasedCount: versions.length,
    isConfluenceConnected: true,
    ...change,
  };
}

export const PRACTICE: PracticeData = {
  projectKey: "SHOP",
  versions: [
    { id: "10", name: "1.4.0 (practice)", lesson: "It cannot ship yet." },
    { id: "9", name: "1.3.0 (practice)", lesson: "It is ready to ship." },
  ],
  issues: [{ id: "101", key: "SHOP-1", title: "Retry failed card payments (practice)" }],
  pages: [{ id: "77", title: "Release notes 1.4.0 (practice)", label: "release-notes" }],
  isComplete: true,
};
