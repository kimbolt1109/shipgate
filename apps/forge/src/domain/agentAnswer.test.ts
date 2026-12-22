import type { Finding, ReleaseReport, VersionCheck, VersionList } from "@shipgate/core";
import { describe, expect, it } from "vitest";

import {
  describeCheckForAgent,
  describeDraftForAgent,
  describeRequestForAgent,
  describeVersionsForAgent,
} from "./agentAnswer";

const SITE = "https://shop.invalid";
const NOTES = { pageId: "20", title: "Release notes 1.4.0" };

function createFinding(change: Partial<Finding>): Finding {
  return {
    id: "R-0000001",
    key: "1|UNFINISHED_ISSUE|SHOP-1",
    rule: "UNFINISHED_ISSUE",
    severity: "BLOCK",
    issueKey: "SHOP-1",
    blockerKey: null,
    page: null,
    message: "SHOP-1 is not done (In Progress).",
    fix: "Finish SHOP-1, or move it to another version.",
    canBeAccepted: true,
    request: null,
    exception: null,
    ...change,
  };
}

function createCheck(change: Partial<ReleaseReport> = {}): VersionCheck {
  return {
    report: {
      projectKey: "SHOP",
      version: { id: "1", name: "1.4.0", releaseDate: null },
      result: "NOT_READY",
      summary: "1 thing blocks this release.",
      date: { day: "2026-12-22", source: "today" },
      issueCount: 3,
      findings: [createFinding({})],
      notChecked: [],
      missingNotes: [],
      notesPages: [NOTES],
      freezePages: [],
      ...change,
    },
    isConfluenceConnected: true,
    canDecide: false,
    checkedAtIso: "2026-12-22T09:00:00.000Z",
  };
}

const DECISION = {
  findingKey: "key",
  reason: "Agreed with the team.",
  atIso: "2026-12-22T09:00:00.000Z",
};

describe("describeCheckForAgent", () => {
  it("gives each finding with its fix and a full link to the place to fix it", () => {
    const answer = describeCheckForAgent(
      createCheck({
        findings: [
          createFinding({}),
          createFinding({ rule: "OPEN_BLOCKER", blockerKey: "OPS-7" }),
          createFinding({ rule: "MISSING_NOTE", page: NOTES }),
          createFinding({ rule: "NO_NOTES", issueKey: null }),
        ],
      }),
      SITE,
    );

    expect(answer).toMatchObject({
      version: "1.4.0",
      project: "SHOP",
      result: "NOT_READY",
      summary: "1 thing blocks this release.",
      dateUsed: "2026-12-22, today",
    });
    expect(answer.findings.map(({ link }) => link)).toEqual([
      `${SITE}/browse/SHOP-1`,
      `${SITE}/browse/OPS-7`,
      `${SITE}/wiki/pages/viewpage.action?pageId=20`,
      undefined,
    ]);
    expect(answer.findings[0]).toEqual({
      id: "R-0000001",
      severity: "BLOCK",
      rule: "UNFINISHED_ISSUE",
      problem: "SHOP-1 is not done (In Progress).",
      issue: "SHOP-1",
      fix: "Finish SHOP-1, or move it to another version.",
      link: `${SITE}/browse/SHOP-1`,
    });
    expect(answer.leftOut).toBeUndefined();
  });

  it("keeps open requests apart from accepted exceptions, with names and no account ids", () => {
    const answer = describeCheckForAgent(
      createCheck({
        findings: [
          createFinding({ request: { ...DECISION, person: { name: "Ada", isYou: false } } }),
          createFinding({
            id: "R-0000002",
            request: { ...DECISION, person: { name: null, isYou: false } },
            exception: { ...DECISION, person: { name: null, isYou: true } },
          }),
          createFinding({
            id: "R-0000003",
            request: { ...DECISION, person: { name: null, isYou: false } },
          }),
        ],
        date: { day: "2027-01-04", source: "release-date" },
      }),
      SITE,
    );

    expect(answer.dateUsed).toBe("today, and 2027-01-04, the release date of the version");
    expect(answer.findings.map(({ id }) => id)).toEqual(["R-0000001", "R-0000003"]);
    expect(answer.openRequests.map(({ id, askedBy }) => [id, askedBy])).toEqual([
      ["R-0000001", "Ada"],
      ["R-0000003", "a person on this site"],
    ]);
    expect(answer.acceptedExceptions).toEqual([
      {
        id: "R-0000002",
        problem: "SHOP-1 is not done (In Progress).",
        reason: DECISION.reason,
        acceptedBy: "you",
        acceptedAt: DECISION.atIso,
      },
    ]);
  });

  it("repeats what was not checked", () => {
    const notChecked = [{ subject: "Release notes", reason: "Not connected.", page: null }];

    expect(describeCheckForAgent(createCheck({ notChecked }), SITE).notChecked).toEqual([
      { subject: "Release notes", reason: "Not connected." },
    ]);
  });

  it("stays well under 1 MB and says what it left out", () => {
    const long = "x".repeat(500);
    const findings = Array.from({ length: 3000 }, (_, index) =>
      createFinding({
        id: `R-${String(index)}`,
        request: { ...DECISION, reason: long, person: { name: "Ada", isYou: false } },
      }),
    );

    const answer = describeCheckForAgent(createCheck({ findings }), SITE);

    expect(Buffer.byteLength(JSON.stringify(answer))).toBeLessThan(1_000_000);
    expect(answer.findings).toHaveLength(500);
    expect(answer.openRequests).toHaveLength(100);
    expect(answer.leftOut).toBe(
      "2500 more findings are not listed. 2900 more open requests are not listed. Open ShipGate in Jira to see all of them.",
    );
  });
});

describe("describeDraftForAgent", () => {
  const missingNotes = [{ key: "SHOP-2", summary: "Show delivery\ndates" }];

  it("gives the missing lines, the page and says that nothing was written", () => {
    expect(describeDraftForAgent(createCheck({ missingNotes }), SITE)).toEqual({
      version: "1.4.0",
      project: "SHOP",
      lines: ["- SHOP-2: Show delivery dates"],
      page: { title: NOTES.title, link: `${SITE}/wiki/pages/viewpage.action?pageId=20` },
      notChecked: [],
      note: "Nothing was written. Paste the lines into the page yourself.",
    });
  });

  it("says how to create the page when there is none", () => {
    const draft = describeDraftForAgent(createCheck({ missingNotes, notesPages: [] }), SITE);

    expect(draft.page).toBeUndefined();
    expect(draft.howToCreatePage).toBe(
      'Create a Confluence page with "1.4.0" in its title and give it the label release-notes.',
    );
  });

  it("claims nothing about the page when the notes could not be read", () => {
    const notChecked = [{ subject: "Release notes", reason: "Not connected.", page: null }];
    const draft = describeDraftForAgent(
      createCheck({ missingNotes, notesPages: [], notChecked }),
      SITE,
    );

    expect(draft.page).toBeUndefined();
    expect(draft.howToCreatePage).toBeUndefined();
    expect(draft.note).toContain("could not be read");
  });

  it("tells an empty draft from an empty version", () => {
    expect(describeDraftForAgent(createCheck(), SITE).note).toBe(
      "Nothing was written. No done issue is missing from the release notes.",
    );
    expect(describeDraftForAgent(createCheck({ issueCount: 0 }), SITE).note).toContain(
      "has no issues",
    );
  });
});

describe("describeVersionsForAgent", () => {
  const list: VersionList = {
    projectKey: "SHOP",
    projectName: "Online shop",
    versions: [
      {
        version: { id: "1", name: "1.4.0", releaseDate: "2027-01-01" },
        result: "REVIEW",
        openFindings: 1,
      },
    ],
    unreleasedCount: 12,
    isConfluenceConnected: true,
  };

  it("lists each version with its result and counts all of them", () => {
    expect(describeVersionsForAgent(list, "Not connected.")).toEqual({
      project: "SHOP",
      versions: [
        { version: "1.4.0", releaseDate: "2027-01-01", result: "REVIEW", openFindings: 1 },
      ],
      unreleasedVersions: 12,
    });
  });

  it("says what was not checked without Confluence", () => {
    const answer = describeVersionsForAgent(
      { ...list, isConfluenceConnected: false },
      "Not connected.",
    );

    expect(answer.notChecked).toBe("Not connected.");
  });
});

describe("describeRequestForAgent", () => {
  it("repeats the finding and says that a person has to decide", () => {
    expect(describeRequestForAgent(createCheck(), "r-0000001")).toEqual({
      version: "1.4.0",
      project: "SHOP",
      finding: { id: "R-0000001", problem: "SHOP-1 is not done (In Progress)." },
      result: "NOT_READY",
      note: "The request is stored, and the result has not changed. Only a person who administers SHOP can accept or decline it, on the ShipGate page of the project.",
    });
  });
});
