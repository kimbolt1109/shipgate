import type { AdfNode, PageLabel } from "@shipgate/core";

import {
  createBulletList,
  createDocument,
  createHeading,
  createParagraph,
  createTable,
} from "@/lib/adfBuilder";

/**
 * What "Add practice data" creates on a site. Every name ends in "(practice)", so that nobody
 * takes it for real work.
 */

interface PracticeVersion {
  readonly name: string;
  /** What this version shows, for the list on the ShipGate page. */
  readonly lesson: string;
}

export interface PracticeIssue {
  readonly title: string;
  /** Null for an issue that stays outside both versions. */
  readonly versionName: string | null;
  readonly isDone: boolean;
  /** Whether the release notes of its version mention it. */
  readonly isInNotes: boolean;
  readonly description: string;
}

export interface PracticePage {
  readonly title: string;
  readonly label: PageLabel;
  readonly body: AdfNode;
}

const OLDER = "1.3.0 (practice)";
const NEWER = "1.4.0 (practice)";

/** Created in this order, so that the version with something to do is the newest one. */
export const PRACTICE_VERSIONS: readonly PracticeVersion[] = [
  { name: OLDER, lesson: "Ready to ship: everything is done and in the release notes." },
  {
    name: NEWER,
    lesson: "Not ready: one issue is not done, one is blocked and one is not in the release notes.",
  },
];

const BLOCKED_TITLE = "Faster checkout page (practice)";
const BLOCKER_TITLE = "Renew the payment certificate (practice)";

/** Which of the practice issues blocks which. */
export const PRACTICE_BLOCK = { blocker: BLOCKER_TITLE, blocked: BLOCKED_TITLE };

export const PRACTICE_ISSUES: readonly PracticeIssue[] = [
  {
    title: "Show order totals with tax (practice)",
    versionName: OLDER,
    isDone: true,
    isInNotes: true,
    description: "Customers see the total with tax before they pay.",
  },
  {
    title: "Remember the delivery address (practice)",
    versionName: OLDER,
    isDone: true,
    isInNotes: true,
    description: "Customers do not type their address again on the next order.",
  },
  {
    title: "Retry failed card payments (practice)",
    versionName: NEWER,
    isDone: true,
    isInNotes: true,
    description: "Retry a card payment twice before showing an error.",
  },
  {
    title: "Show delivery dates on the order page (practice)",
    versionName: NEWER,
    isDone: true,
    isInNotes: false,
    description: "Done, but nobody added it to the release notes.",
  },
  {
    title: "Search by order number (practice)",
    versionName: NEWER,
    isDone: false,
    isInNotes: false,
    description: "Still being worked on.",
  },
  {
    title: BLOCKED_TITLE,
    versionName: NEWER,
    isDone: true,
    isInNotes: true,
    description: "Done, but it cannot go live before the certificate is renewed.",
  },
  {
    title: BLOCKER_TITLE,
    versionName: null,
    isDone: false,
    isInNotes: false,
    description: "Not part of a version. It blocks the faster checkout page.",
  },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS_UNTIL_FREEZE = 30;
const FREEZE_LENGTH_DAYS = 7;

/** `issues` are the created ones, so that the notes can name their keys. */
export function createPracticePages(
  issues: readonly { readonly key: string; readonly title: string }[],
  today: string,
): PracticePage[] {
  const createNotes = (versionName: string): PracticePage => ({
    title: `Release notes ${versionName}`,
    label: "release-notes",
    body: createDocument(
      createHeading("What is new"),
      createBulletList(
        ...issues
          .filter(({ title }) => isInNotesOf(title, versionName))
          .map(({ key, title }) => `${key}: ${title}`),
      ),
    ),
  });

  return [
    createNotes(OLDER),
    createNotes(NEWER),
    {
      title: "Release freezes (practice)",
      label: "release-freeze",
      body: createDocument(
        createParagraph(
          "Nothing ships during a freeze. Write one window per row, with its first day, its last day and why. Set the first day of this window to today to see the result change.",
        ),
        createTable(
          ["First day", "Last day", "Reason"],
          [
            addDays(today, DAYS_UNTIL_FREEZE),
            addDays(today, DAYS_UNTIL_FREEZE + FREEZE_LENGTH_DAYS),
            "Holiday sale (practice)",
          ],
        ),
      ),
    },
  ];
}

function isInNotesOf(title: string, versionName: string): boolean {
  return PRACTICE_ISSUES.some(
    (issue) => issue.title === title && issue.versionName === versionName && issue.isInNotes,
  );
}

function addDays(day: string, count: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY_MS).toISOString().slice(0, 10);
}
