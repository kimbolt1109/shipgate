import {
  SourceUnavailableError,
  type AdfNode,
  type Finding,
  type RuleCode,
  type VersionCheck,
} from "@shipgate/core";
import { NeedsAuthenticationError } from "@forge/api";
import { describe, expect, it } from "vitest";

import type { AppPorts } from "@/domain/appPorts";
import { createPracticeDataService } from "@/domain/practiceData";
import { createMemorySite, type MemorySiteOptions } from "@/infrastructure/memorySite";
import { createDocument, createParagraph } from "@/lib/adfBuilder";

import { createReleaseService, NOT_CONNECTED } from "./releaseService";

const TODAY = "2026-12-22";
const clock = { nowIso: () => `${TODAY}T09:00:00.000Z` };
const ADMIN = { projectKey: "SHOP", accountId: "admin" };
const MEMBER = { projectKey: "SHOP", accountId: "member" };
const REASON = "Agreed with the release owner.";
const NEWER = { versionName: "1.4.0 (practice)" };

function setUp(
  options: MemorySiteOptions = {},
  override: (ports: AppPorts) => AppPorts = (p) => p,
) {
  const site = createMemorySite({ admins: ["admin"], ...options });
  const ports = override(site.ports);
  const releases = createReleaseService({ ...ports, clock });
  const addPracticeData = createPracticeDataService({
    jira: ports.jira,
    workspace: ports.practiceWorkspace,
    records: ports.practiceRecords,
    clock,
  });
  return { site, releases, add: () => addPracticeData.add(ADMIN, "1") };
}

async function setUpPractice(
  options: MemorySiteOptions = {},
  override?: (ports: AppPorts) => AppPorts,
) {
  const setup = setUp(options, override);
  const data = await setup.add();
  return { ...setup, data };
}

function findRule(check: VersionCheck, rule: RuleCode): Finding {
  const finding = check.report.findings.find((candidate) => candidate.rule === rule);
  if (finding === undefined) {
    throw new Error(`no ${rule} finding`);
  }
  return finding;
}

const rulesOf = (check: VersionCheck): RuleCode[] => check.report.findings.map(({ rule }) => rule);

describe("listing versions", () => {
  it("gives the newest first, with the result and the number of open findings", async () => {
    const { releases } = await setUpPractice();

    const list = await releases.listVersions(MEMBER);

    expect(list).toMatchObject({
      projectKey: "SHOP",
      projectName: "Online shop",
      unreleasedCount: 2,
      isConfluenceConnected: true,
    });
    expect(
      list.versions.map(({ version, result, openFindings }) => [
        version.name,
        result,
        openFindings,
      ]),
    ).toEqual([
      ["1.4.0 (practice)", "NOT_READY", 3],
      ["1.3.0 (practice)", "READY", 0],
    ]);
  });

  it("lists ten and counts the rest, reading the pages once", async () => {
    let reads = 0;
    const { site, releases } = setUp({}, (ports) => ({
      ...ports,
      confluence: {
        listPages: (...request) => {
          reads += 1;
          return ports.confluence.listPages(...request);
        },
      },
    }));
    for (let number = 1; number <= 12; number += 1) {
      site.addVersion(`${String(number)}.0`);
    }

    const list = await releases.listVersions(MEMBER);

    expect(list.versions).toHaveLength(10);
    expect(list.unreleasedCount).toBe(12);
    expect(list.versions[0]?.version.name).toBe("12.0");
    expect(list.versions[0]?.result).toBe("EMPTY");
    expect(reads).toBe(2);
  });
});

describe("checking a version", () => {
  it("says who may decide, when it was checked and what the version holds back", async () => {
    const { releases } = await setUpPractice();

    const asMember = await releases.checkVersion(MEMBER, NEWER);
    const asAdmin = await releases.checkVersion(ADMIN, NEWER);

    expect([asMember.canDecide, asAdmin.canDecide]).toEqual([false, true]);
    expect(asMember.checkedAtIso).toBe(clock.nowIso());
    expect(asMember.report.date).toEqual({ day: TODAY, source: "today" });
    expect(rulesOf(asMember)).toEqual(["UNFINISHED_ISSUE", "OPEN_BLOCKER", "MISSING_NOTE"]);
  });

  it("finds a version by its id and by its name in any case", async () => {
    const { releases, data } = await setUpPractice();
    const id = data.versions[1]?.id ?? "";

    const byId = await releases.checkVersion(MEMBER, { versionId: id });
    const byName = await releases.checkVersion(MEMBER, { versionName: " 1.4.0 (PRACTICE) " });

    expect(byId.report.version).toEqual(byName.report.version);
  });

  it("names the versions there are when the name is wrong or missing", async () => {
    const { releases } = await setUpPractice();
    const names = "1.4.0 (practice) and 1.3.0 (practice).";

    await expect(releases.checkVersion(MEMBER, { versionName: "2.0" })).rejects.toThrow(
      `SHOP has no unreleased version called "2.0". Its unreleased versions are ${names}`,
    );
    await expect(releases.checkVersion(MEMBER, { versionName: undefined })).rejects.toThrow(
      `Say which version. The unreleased versions of SHOP are ${names}`,
    );
  });

  it("finds a version with or without its v", async () => {
    const { site, releases } = setUp();
    site.addVersion("v2.0");
    site.addVersion("1.0");
    const findName = async (versionName: string) =>
      (await releases.checkVersion(MEMBER, { versionName })).report.version.name;

    expect(await findName("2.0")).toBe("v2.0");
    expect(await findName("v1.0")).toBe("1.0");
  });

  it("never guesses between two versions that differ only in the v", async () => {
    const { site, releases } = setUp();
    site.addVersion("v2.0");
    site.addVersion("2.0");
    const findName = async (versionName: string) =>
      (await releases.checkVersion(MEMBER, { versionName })).report.version.name;

    expect(await findName("2.0")).toBe("2.0");
    expect(await findName("v2.0")).toBe("v2.0");
    await expect(findName("V2.0")).rejects.toThrow('no unreleased version called "V2.0"');
  });

  it("names at most ten versions", async () => {
    const { site, releases } = setUp();
    for (let number = 1; number <= 13; number += 1) {
      site.addVersion(`${String(number)}.0`);
    }

    await expect(releases.checkVersion(MEMBER, { versionName: "99" })).rejects.toThrow(
      "are 13.0, 12.0, 11.0, 10.0, 9.0, 8.0, 7.0, 6.0, 5.0, 4.0 and 3 more.",
    );
  });

  it("says when there is no unreleased version at all", async () => {
    const { releases } = setUp();

    await expect(releases.checkVersion(MEMBER, { versionName: "1.0" })).rejects.toThrow(
      "SHOP has no unreleased version. Create one under Releases in Jira.",
    );
  });

  it("does not open a version of another project by its id", async () => {
    const { site, releases } = setUp();
    const id = site.addVersion("1.0", { projectKey: "OPS" });

    await expect(releases.checkVersion(MEMBER, { versionId: id })).rejects.toThrow(
      "That version of SHOP does not exist any more.",
    );
  });

  it("blocks a freeze that is on today, although the release date lies after it", async () => {
    const { site, releases } = setUp();
    const versionId = site.addVersion("2.0", { releaseDate: "2027-02-01" });
    const key = site.addIssue({ summary: "Done", versionId, isDone: true });
    site.addPage("Release notes 2.0", createDocument(createParagraph(key)), "release-notes");
    site.addPage(
      "Release freezes",
      createDocument(createParagraph(`${TODAY} to 2026-12-28 Winter sale`)),
      "release-freeze",
    );

    const { report } = await releases.checkVersion(MEMBER, { versionId });

    expect(report.result).toBe("NOT_READY");
    expect(report.date).toEqual({ day: "2027-02-01", source: "release-date" });
    expect(report.findings.map(({ rule, message }) => [rule, message])).toEqual([
      ["FREEZE", `${TODAY} is in a release freeze, ${TODAY} to 2026-12-28: Winter sale.`],
    ]);
  });

  it("answers a stranger and a missing project the same way", async () => {
    const { releases } = await setUpPractice({ strangers: ["stranger"] });

    for (const reader of [
      { projectKey: "SHOP", accountId: "stranger" },
      { projectKey: "NOPE", accountId: "member" },
    ]) {
      const hidden = `${reader.projectKey} does not exist, or you may not see it.`;
      await expect(releases.listVersions(reader)).rejects.toThrow(hidden);
      await expect(releases.checkVersion(reader, NEWER)).rejects.toThrow(hidden);
    }
  });

  it("keeps Jira's half working when Confluence is not connected", async () => {
    const { releases } = await setUpPractice({ isConfluenceConnected: false });

    const check = await releases.checkVersion(MEMBER, { versionName: "1.3.0 (practice)" });

    expect(check.isConfluenceConnected).toBe(false);
    expect(check.report.result).toBe("REVIEW");
    expect(check.report.notChecked.map(({ subject, reason }) => [subject, reason])).toEqual([
      ["Release notes", NOT_CONNECTED],
      ["Release freezes", NOT_CONNECTED],
    ]);
  });

  it("repeats the failure of a broken Confluence instead of passing the version", async () => {
    const { releases } = await setUpPractice({}, (ports) => ({
      ...ports,
      confluence: {
        listPages: () =>
          Promise.reject(new SourceUnavailableError("Confluence is down. Try again.")),
      },
    }));

    const check = await releases.checkVersion(MEMBER, { versionName: "1.3.0 (practice)" });

    expect(check.isConfluenceConnected).toBe(true);
    expect(check.report.result).toBe("REVIEW");
    expect(check.report.notChecked[0]?.reason).toBe("Confluence is down. Try again.");
  });

  it.each([new NeedsAuthenticationError("Consent", "service"), new RangeError("bug")])(
    "does not swallow %o from Confluence",
    async (failure) => {
      const { site, releases } = setUp({}, (ports) => ({
        ...ports,
        confluence: { listPages: () => Promise.reject(failure) },
      }));
      const versionId = site.addVersion("1.0");

      await expect(releases.checkVersion(MEMBER, { versionId })).rejects.toBe(failure);
    },
  );

  it("shows the name of a person the issues name, and nobody's account id", async () => {
    const { site, releases } = setUp();
    const versionId = site.addVersion("2.0");
    site.addIssue({
      summary: "Open",
      versionId,
      reporter: { accountId: "member", displayName: "Morgan Lee" },
    });
    const before = await releases.checkVersion(MEMBER, { versionId });
    const findingId = before.report.findings[0]?.id ?? "";
    await releases.askForException(MEMBER, {
      version: { versionId },
      findingId,
      reason: REASON,
    });

    const own = await releases.checkVersion(MEMBER, { versionId });
    const other = await releases.checkVersion(ADMIN, { versionId });

    expect(own.report.findings[0]?.request?.person).toEqual({ name: "Morgan Lee", isYou: true });
    expect(other.report.findings[0]?.request?.person).toEqual({
      name: "Morgan Lee",
      isYou: false,
    });
    expect(JSON.stringify(other)).not.toContain('"member"');
  });
});

describe("asking for an exception", () => {
  it("stores the request with the caller and leaves the result as it was", async () => {
    const { site, releases, data } = await setUpPractice();
    const before = await releases.checkVersion(MEMBER, NEWER);
    const { id, key } = findRule(before, "MISSING_NOTE");

    const after = await releases.askForException(MEMBER, {
      version: NEWER,
      findingId: id.toLowerCase(),
      reason: `  ${REASON}  `,
    });

    expect(after.report.result).toBe(before.report.result);
    expect(findRule(after, "MISSING_NOTE").request).toEqual({
      findingKey: key,
      reason: REASON,
      person: { name: null, isYou: true },
      atIso: clock.nowIso(),
    });
    expect(await site.ports.decisions.list("request", data.versions[1]?.id ?? "")).toEqual([
      { findingKey: key, reason: REASON, accountId: "member", createdAtIso: clock.nowIso() },
    ]);
    expect(await releases.checkVersion(MEMBER, NEWER)).toMatchObject({
      report: after.report,
    });
  });

  it("happens once for a finding", async () => {
    const { releases } = await setUpPractice();
    const { id } = findRule(await releases.checkVersion(MEMBER, NEWER), "MISSING_NOTE");
    const choice = { version: NEWER, findingId: id, reason: REASON };
    await releases.askForException(MEMBER, choice);

    await expect(releases.askForException(MEMBER, choice)).rejects.toThrow("open request already");
    await releases.acceptException(ADMIN, choice);
    await expect(releases.askForException(MEMBER, choice)).rejects.toThrow("accepted already");
  });

  it("needs a reason of 10 to 500 characters and a finding that exists", async () => {
    const { releases } = await setUpPractice();
    const { id } = findRule(await releases.checkVersion(MEMBER, NEWER), "MISSING_NOTE");
    const ask = (findingId: string, reason: string) =>
      releases.askForException(MEMBER, { version: NEWER, findingId, reason });

    await expect(ask(id, "because")).rejects.toThrow("at least 10 characters");
    await expect(ask(id, "x".repeat(501))).rejects.toThrow("500 characters or fewer");
    await expect(ask("R-0000000", REASON)).rejects.toThrow(
      "1.4.0 (practice) has no finding R-0000000. Check it again, because the version may have changed.",
    );
  });

  it("is refused for a freeze, which only its page can change", async () => {
    const { site, releases } = setUp();
    const versionId = site.addVersion("2.0");
    site.addIssue({ summary: "Done", versionId, isDone: true });
    site.addPage(
      "Release freezes",
      createDocument(createParagraph(`${TODAY} to 2026-12-28 Winter sale`)),
      "release-freeze",
    );
    const { id } = findRule(await releases.checkVersion(MEMBER, { versionId }), "FREEZE");
    const choice = { version: { versionId }, findingId: id, reason: REASON };
    const refusal =
      'A release freeze cannot be accepted. If its dates are wrong, change them on the page "Release freezes".';

    await expect(releases.askForException(MEMBER, choice)).rejects.toThrow(refusal);
    await expect(releases.acceptException(ADMIN, choice)).rejects.toThrow(refusal);
  });
});

describe("deciding", () => {
  const DENIED = "Only people who administer SHOP can accept, decline or undo an exception.";

  it("is only for people who administer the project", async () => {
    const { releases } = await setUpPractice();
    const { id } = findRule(await releases.checkVersion(MEMBER, NEWER), "OPEN_BLOCKER");
    const choice = { version: NEWER, findingId: id, reason: REASON };

    await expect(releases.acceptException(MEMBER, choice)).rejects.toThrow(DENIED);
    await expect(releases.declineRequest(MEMBER, choice)).rejects.toThrow(DENIED);
    await expect(releases.undoException(MEMBER, choice)).rejects.toThrow(DENIED);
  });

  it("accepts with a comment on the issue, keeps the finding visible and can undo it", async () => {
    const { site, releases } = await setUpPractice();
    const before = await releases.checkVersion(ADMIN, NEWER);
    const { id, issueKey } = findRule(before, "OPEN_BLOCKER");
    const choice = { version: NEWER, findingId: id, reason: REASON };
    await releases.askForException(MEMBER, choice);

    const accepted = await releases.acceptException(ADMIN, choice);

    expect(findRule(accepted, "OPEN_BLOCKER").exception).toMatchObject({
      reason: REASON,
      person: { isYou: true },
    });
    expect(accepted.report.findings).toHaveLength(3);
    const comments = site.readComments(issueKey ?? "");
    expect(JSON.stringify(comments)).toContain(`Reason: ${REASON}`);

    const undone = await releases.undoException(ADMIN, choice);

    const reopened = findRule(undone, "OPEN_BLOCKER");
    expect(reopened.exception).toBeNull();
    expect(reopened.request).toMatchObject({ reason: REASON });
    expect(site.readComments(issueKey ?? "")).toHaveLength(2);
  });

  it("turns a version ready once everything is accepted", async () => {
    const { releases } = await setUpPractice();
    const before = await releases.checkVersion(ADMIN, NEWER);
    let after = before;
    for (const { id } of before.report.findings) {
      after = await releases.acceptException(ADMIN, {
        version: NEWER,
        findingId: id,
        reason: REASON,
      });
    }

    expect(after.report.result).toBe("READY");
    expect(after.report.summary).toBe("Nothing is open. 3 exceptions were accepted.");
  });

  it("changes nothing when Jira does not take the comment", async () => {
    const { releases } = await setUpPractice({}, (ports) => ({
      ...ports,
      jira: {
        ...ports.jira,
        addComment: () => Promise.reject(new SourceUnavailableError("No comments here.")),
      },
    }));
    const { id } = findRule(await releases.checkVersion(ADMIN, NEWER), "OPEN_BLOCKER");

    await expect(
      releases.acceptException(ADMIN, { version: NEWER, findingId: id, reason: REASON }),
    ).rejects.toThrow("No comments here.");

    const after = await releases.checkVersion(ADMIN, NEWER);
    expect(findRule(after, "OPEN_BLOCKER").exception).toBeNull();
  });

  it("writes no comment on an issue that is not in the version", async () => {
    const { site, releases } = setUp();
    const versionId = site.addVersion("2.0");
    const inVersion = site.addIssue({ summary: "Done", versionId, isDone: true });
    const outside = site.addIssue({ summary: "Outside" });
    const notes: AdfNode = createDocument(createParagraph(`${inVersion} and ${outside}`));
    site.addPage("Release notes 2.0", notes, "release-notes");
    const { id } = findRule(
      await releases.checkVersion(ADMIN, { versionId }),
      "NOTE_WITHOUT_ISSUE",
    );

    const accepted = await releases.acceptException(ADMIN, {
      version: { versionId },
      findingId: id,
      reason: REASON,
    });

    expect(accepted.report.result).toBe("READY");
    expect(site.readComments(outside)).toEqual([]);
  });

  it("declines a request, and only when there is an open one", async () => {
    const { releases } = await setUpPractice();
    const { id } = findRule(await releases.checkVersion(ADMIN, NEWER), "MISSING_NOTE");
    const choice = { version: NEWER, findingId: id, reason: REASON };

    await expect(releases.declineRequest(ADMIN, choice)).rejects.toThrow("no open request");
    await releases.askForException(MEMBER, choice);
    const declined = await releases.declineRequest(ADMIN, choice);
    expect(findRule(declined, "MISSING_NOTE").request).toBeNull();

    await releases.acceptException(ADMIN, choice);
    await expect(releases.declineRequest(ADMIN, choice)).rejects.toThrow("Undo the exception");
    await expect(releases.acceptException(ADMIN, choice)).rejects.toThrow("accepted already");
  });

  it("has nothing to undo on a finding that was not accepted", async () => {
    const { releases } = await setUpPractice();
    const { id } = findRule(await releases.checkVersion(ADMIN, NEWER), "MISSING_NOTE");

    await expect(releases.undoException(ADMIN, { version: NEWER, findingId: id })).rejects.toThrow(
      "is not accepted, so there is nothing to undo.",
    );
  });
});
