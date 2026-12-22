import { SourceUnavailableError } from "@shipgate/core";
import { describe, expect, it } from "vitest";

import type { AppPorts } from "@/domain/appPorts";
import { createMemorySite, type MemorySiteOptions } from "@/infrastructure/memorySite";

import { createPracticeDataService, type PracticeWorkspacePort } from "./practiceData";
import { createReleaseService } from "./releaseService";

const TODAY = "2026-12-22";
const clock = { nowIso: () => `${TODAY}T09:00:00.000Z` };
const ADMIN = { projectKey: "SHOP", accountId: "admin" };
const MEMBER = { projectKey: "SHOP", accountId: "member" };

function setUp(
  options: MemorySiteOptions = {},
  change: (workspace: PracticeWorkspacePort, ports: AppPorts) => PracticeWorkspacePort = (w) => w,
) {
  const site = createMemorySite({ admins: ["admin"], ...options });
  const { ports } = site;
  const practiceData = createPracticeDataService({
    jira: ports.jira,
    workspace: change(ports.practiceWorkspace, ports),
    records: ports.practiceRecords,
    clock,
  });
  const releases = createReleaseService({ ...ports, clock });
  return { site, practiceData, releases };
}

const readNotesPages = async (ports: AppPorts) => ports.confluence.listPages("release-notes", []);

describe("adding practice data", () => {
  it("shows one version that is not ready and one that is, for exactly its reasons", async () => {
    const { practiceData, releases } = setUp();

    const data = await practiceData.add(ADMIN, "1");
    const [newer, older] = await Promise.all(
      [...data.versions].reverse().map(({ id }) => releases.checkVersion(ADMIN, { versionId: id })),
    );

    expect(data.isComplete).toBe(true);
    expect(data.projectKey).toBe("SHOP");
    expect(data.versions.map(({ name }) => name)).toEqual(["1.3.0 (practice)", "1.4.0 (practice)"]);
    expect(data.issues).toHaveLength(7);
    expect(data.pages.map(({ label }) => label)).toEqual([
      "release-notes",
      "release-notes",
      "release-freeze",
    ]);
    expect([...data.issues, ...data.pages].every(({ title }) => title.endsWith("(practice)"))).toBe(
      true,
    );
    expect(newer?.report.result).toBe("NOT_READY");
    expect(newer?.report.findings.map(({ rule }) => rule)).toEqual([
      "UNFINISHED_ISSUE",
      "OPEN_BLOCKER",
      "MISSING_NOTE",
    ]);
    expect(newer?.report.notChecked).toEqual([]);
    expect(older?.report.result).toBe("READY");
    expect(older?.report.findings).toEqual([]);
  });

  it("puts a freeze on the page that starts in thirty days, so that editing it shows", async () => {
    const { site, practiceData } = setUp();
    await practiceData.add(ADMIN, "1");

    const freezes = await site.ports.confluence.listPages("release-freeze", []);

    expect(freezes).toHaveLength(1);
    expect(JSON.stringify(freezes)).toContain("2027-01-21");
    expect(JSON.stringify(freezes)).toContain("2027-01-28");
    expect(JSON.stringify(freezes)).not.toContain(TODAY);
  });

  it("is only for people who administer the project", async () => {
    const { practiceData } = setUp();

    await expect(practiceData.add(MEMBER, "1")).rejects.toThrow(
      "Only people who administer SHOP can add or remove practice data.",
    );
    expect(await practiceData.get(MEMBER)).toBeNull();
  });

  it("stops before creating anything when the project has no releases", async () => {
    const { site, practiceData } = setUp({ hasReleases: false });

    await expect(practiceData.add(ADMIN, "1")).rejects.toThrow(
      "This project has no releases switched on.",
    );
    expect(await practiceData.get(ADMIN)).toBeNull();
    expect(await site.ports.jira.listUnreleasedVersions("SHOP")).toEqual([]);
  });

  it("is never added twice", async () => {
    const { practiceData } = setUp();
    await practiceData.add(ADMIN, "1");

    await expect(practiceData.add(ADMIN, "1")).rejects.toThrow("Remove it first.");
  });

  it("records every single item, so that a half-finished add can be removed", async () => {
    for (const [method, call] of [
      ["createVersion", 2],
      ["createIssue", 3],
      ["createPage", 2],
      ["labelPage", 1],
    ] as const) {
      let calls = 0;
      const { site, practiceData } = setUp({}, (workspace) => {
        const original = workspace[method] as (...args: unknown[]) => Promise<never>;
        return {
          ...workspace,
          [method]: (...args: unknown[]) => {
            calls += 1;
            return calls === call
              ? Promise.reject(new SourceUnavailableError("Jira is down."))
              : original(...args);
          },
        };
      });
      const mine = site.addIssue({ summary: "Real work" });
      const myVersion = site.addVersion("Real version");

      await expect(practiceData.add(ADMIN, "1")).rejects.toThrow("Jira is down.");
      expect(await practiceData.get(ADMIN), method).toMatchObject({ isComplete: false });
      await practiceData.remove(ADMIN);

      expect(await practiceData.get(ADMIN)).toBeNull();
      const versions = await site.ports.jira.listUnreleasedVersions("SHOP");
      expect(
        versions.map(({ id }) => id),
        method,
      ).toEqual([myVersion]);
      expect(await readNotesPages(site.ports), method).toEqual([]);
      await expect(site.ports.jira.addComment(mine, {})).resolves.toBeUndefined();
      await expect(site.ports.jira.addComment("SHOP-2", {})).rejects.toThrow("Could not find");
    }
  });
});

describe("adding practice data to a slow site", () => {
  const later = (milliseconds: number) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds));

  it("forgets no item when an earlier save takes longer than the next ones", async () => {
    const { ports } = createMemorySite({ admins: ["admin"] });
    let issueCount = 0;
    let delay = 40;
    const practiceData = createPracticeDataService({
      jira: ports.jira,
      workspace: {
        ...ports.practiceWorkspace,
        createIssue: (issue) => {
          issueCount += 1;
          return issueCount === 7
            ? Promise.reject(new SourceUnavailableError("Jira is down."))
            : ports.practiceWorkspace.createIssue(issue);
        },
      },
      records: {
        ...ports.practiceRecords,
        save: async (data) => {
          delay -= 5;
          await later(delay);
          await ports.practiceRecords.save(data);
        },
      },
      clock,
    });

    await expect(practiceData.add(ADMIN, "1")).rejects.toThrow("Jira is down.");
    expect((await practiceData.get(ADMIN))?.issues).toHaveLength(6);
  });

  it("creates the issues side by side, and the pages while the issues are completed", async () => {
    const running = new Set<string>();
    const seenTogether = new Set<string>();
    const watch = async <T>(name: string, work: () => Promise<T>): Promise<T> => {
      running.add(name);
      await later(5);
      seenTogether.add([...running].sort().join(" + "));
      running.delete(name);
      return work();
    };
    let issueNumber = 0;
    const { practiceData } = setUp({}, (workspace) => ({
      ...workspace,
      createIssue: (issue) => {
        issueNumber += 1;
        return watch(`issue ${String(issueNumber)}`, () => workspace.createIssue(issue));
      },
      linkBlocker: (...keys) => watch("link", () => workspace.linkBlocker(...keys)),
      createPage: (...page) => watch("page", () => workspace.createPage(...page)),
    }));

    await practiceData.add(ADMIN, "1");

    expect([...seenTogether]).toContain(
      "issue 1 + issue 2 + issue 3 + issue 4 + issue 5 + issue 6 + issue 7",
    );
    expect([...seenTogether]).toContain("link + page");
  });
});

describe("removing practice data", () => {
  it("deletes exactly what was created and nothing else", async () => {
    const { site, practiceData } = setUp();
    const mine = site.addIssue({ summary: "Real work" });
    const myVersion = site.addVersion("Real version");
    const myPage = site.addPage("Release notes Real version", null, "release-notes");
    const data = await practiceData.add(ADMIN, "1");

    await practiceData.remove(ADMIN);

    expect(await practiceData.get(ADMIN)).toBeNull();
    const versions = await site.ports.jira.listUnreleasedVersions("SHOP");
    expect(versions.map(({ id }) => id)).toEqual([myVersion]);
    expect((await readNotesPages(site.ports))?.map(({ pageId }) => pageId)).toEqual([myPage]);
    await expect(site.ports.jira.addComment(mine, {})).resolves.toBeUndefined();
    for (const { key } of data.issues) {
      await expect(site.ports.jira.addComment(key, {})).rejects.toThrow("Could not find");
    }
  });

  it("keeps the record when a removal fails, so that it can be tried again", async () => {
    let isBroken = true;
    const { practiceData } = setUp({}, (workspace) => ({
      ...workspace,
      deleteVersion: (id) =>
        isBroken
          ? Promise.reject(new SourceUnavailableError("Jira is down."))
          : workspace.deleteVersion(id),
    }));
    await practiceData.add(ADMIN, "1");

    await expect(practiceData.remove(ADMIN)).rejects.toThrow("Jira is down.");
    expect(await practiceData.get(ADMIN)).not.toBeNull();

    isBroken = false;
    await practiceData.remove(ADMIN);
    expect(await practiceData.get(ADMIN)).toBeNull();
  });

  it("asks for administration of the project the data is in, not of the one that is open", async () => {
    const site = createMemorySite();
    const { ports } = site;
    const practiceData = createPracticeDataService({
      jira: {
        ...ports.jira,
        getAccess: async (project, accountId) => ({
          canBrowse: true,
          canAdminister: accountId === "admin" || project.key === "OPS",
        }),
      },
      workspace: ports.practiceWorkspace,
      records: ports.practiceRecords,
      clock,
    });
    await practiceData.add(ADMIN, "1");

    await expect(practiceData.remove({ projectKey: "OPS", accountId: "other" })).rejects.toThrow(
      "Only people who administer SHOP can add or remove practice data.",
    );
    await practiceData.remove({ projectKey: "OPS", accountId: "admin" });
    expect(await practiceData.get(ADMIN)).toBeNull();
  });

  it("does nothing when there is none", async () => {
    const { practiceData } = setUp();

    await expect(practiceData.remove(MEMBER)).resolves.toBeUndefined();
  });

  it("refuses a stranger everything", async () => {
    const { practiceData } = setUp({ strangers: ["stranger"] });
    const stranger = { projectKey: "SHOP", accountId: "stranger" };

    for (const run of [
      () => practiceData.get(stranger),
      () => practiceData.listSpaces(stranger),
      () => practiceData.add(stranger, "1"),
      () => practiceData.remove(stranger),
    ]) {
      await expect(run()).rejects.toThrow("SHOP does not exist, or you may not see it.");
    }
  });

  it("offers the Confluence spaces it can go to", async () => {
    const { practiceData } = setUp();

    expect(await practiceData.listSpaces(MEMBER)).toEqual([
      { id: "1", key: "TEAM", name: "Team space" },
    ]);
  });
});
