import type { AddressInfo } from "node:net";

import type {
  PracticeData,
  Reply,
  ResolverAnswers,
  VersionCheck,
  VersionList,
} from "@shipgate/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createLocalServer } from "@/api/localServer";
import { createApp } from "@/app";
import type {
  AgentCheck,
  AgentDraft,
  AgentRequestAnswer,
  AgentVersionList,
} from "@/domain/agentAnswer";
import { createMemorySite, type MemorySite } from "@/infrastructure/memorySite";
import { createLogger } from "@/lib/logger";

const REASON = "Agreed with the release owner.";
const NEWER = "1.4.0 (practice)";

let site: MemorySite;
let baseUrl: string;
let close: () => Promise<void>;

beforeEach(async () => {
  const logger = createLogger("error", () => undefined);
  site = createMemorySite({ strangers: ["stranger"], admins: ["admin"] });
  const app = createApp(site.ports, logger);
  const server = createLocalServer(app, logger);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  close = () => new Promise((resolve) => void server.close(() => resolve()));
});

afterEach(() => close());

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return (await response.json()) as T;
}

async function ask<Name extends keyof ResolverAnswers>(
  resolver: Name,
  payload: object = {},
  accountId = "admin",
): Promise<ResolverAnswers[Name]> {
  const context = { accountId, extension: { project: { key: "SHOP" } } };
  const reply = await post<Reply<ResolverAnswers[Name]>>(`/api/resolvers/${resolver}`, {
    payload,
    context,
  });
  if (!reply.ok) {
    throw new Error(reply.error.message);
  }
  return reply.data;
}

function act<T>(action: string, inputs: object, account: string | null = "member"): Promise<T> {
  const context = account === null ? {} : { principal: { accountId: account } };
  return post<T>(`/api/actions/${action}`, {
    payload: { context: { jira: { projectKey: "SHOP" } }, ...inputs },
    context,
  });
}

const addPracticeData = (): Promise<PracticeData> => ask("addPracticeData", { spaceId: "1" });

describe("what a person does in Jira", () => {
  it("goes from practice data to a decided version and back to an empty project", async () => {
    await addPracticeData();
    const list: VersionList = await ask("listVersions");
    const versionId = list.versions[0]?.version.id ?? "";
    const before: VersionCheck = await ask("checkVersion", { versionId });
    expect(before.report.result).toBe("NOT_READY");
    const [unfinished, blocker, note] = before.report.findings.map(({ id }) => id);

    await ask("askForException", { versionId, findingId: note, reason: REASON }, "member");
    await ask("declineRequest", { versionId, findingId: note });
    for (const findingId of [unfinished, blocker]) {
      await ask("acceptException", { versionId, findingId, reason: REASON });
    }
    const review: VersionCheck = await ask("checkVersion", { versionId });
    expect(review.report.result).toBe("REVIEW");

    const reopened: VersionCheck = await ask("undoException", { versionId, findingId: blocker });
    expect(reopened.report.result).toBe("NOT_READY");

    await ask("removePracticeData");
    expect(await ask("getPracticeData")).toBeNull();
    expect((await ask("listVersions")).versions).toEqual([]);
  });

  it("offers the spaces for the practice pages", async () => {
    expect(await ask("listPracticeSpaces")).toEqual([{ id: "1", key: "TEAM", name: "Team space" }]);
  });

  it("is not fooled by an account or a project that the browser sends", async () => {
    await addPracticeData();
    const { versions } = await ask("listVersions");
    const versionId = versions[0]?.version.id ?? "";
    const check: VersionCheck = await ask("checkVersion", { versionId });
    const findingId = check.report.findings[0]?.id;

    await expect(
      ask(
        "acceptException",
        { versionId, findingId, reason: REASON, accountId: "admin" },
        "member",
      ),
    ).rejects.toThrow("Only people who administer SHOP");
    await expect(ask("listVersions", {}, "")).rejects.toThrow("needs to know who is asking");
  });
});

describe("the page under Apps, which is not open in a project", () => {
  const askThere = <Name extends keyof ResolverAnswers>(
    resolver: Name,
    payload: object,
    accountId = "member",
  ): Promise<Reply<ResolverAnswers[Name]>> =>
    post(`/api/resolvers/${resolver}`, {
      payload,
      context: { accountId, extension: { type: "jira:globalPage" } },
    });

  it("offers the projects and answers for the one that was chosen", async () => {
    expect(await askThere("listProjects", {})).toMatchObject({
      ok: true,
      data: [{ key: "SHOP" }, { key: "OPS" }],
    });
    expect(await askThere("listVersions", { projectKey: "OPS" })).toMatchObject({
      ok: true,
      data: { projectKey: "OPS" },
    });
    expect(await askThere("listVersions", {})).toMatchObject({ ok: false });
  });

  it("shows a stranger no project, not even one they name", async () => {
    expect(await askThere("listProjects", {}, "stranger")).toEqual({ ok: true, data: [] });
    expect(await askThere("listVersions", { projectKey: "SHOP" }, "stranger")).toMatchObject({
      ok: false,
      error: { message: "SHOP does not exist, or you may not see it." },
    });
    expect(await askThere("listProjects", {}, "")).toMatchObject({ ok: false });
  });

  it("does not let the browser choose another project on the page inside a project", async () => {
    expect((await ask("listVersions", { projectKey: "OPS" })).projectKey).toBe("SHOP");
  });
});

describe("what an agent does", () => {
  it("lists the versions, checks one, drafts the notes and asks for an exception", async () => {
    await addPracticeData();

    const list = await act<AgentVersionList>("listVersions", {});
    expect(list.versions.map(({ version, result }) => [version, result])).toEqual([
      [NEWER, "NOT_READY"],
      ["1.3.0 (practice)", "READY"],
    ]);

    const check = await act<AgentCheck>("checkVersion", { versionName: NEWER });
    expect(check.findings.map(({ rule }) => rule)).toEqual([
      "UNFINISHED_ISSUE",
      "OPEN_BLOCKER",
      "MISSING_NOTE",
    ]);
    expect(check.findings[0]?.link).toMatch(/^https:\/\/shop\.invalid\/browse\/SHOP-\d+$/u);

    const draft = await act<AgentDraft>("draftReleaseNotes", { versionName: NEWER });
    expect(draft.lines).toEqual([
      expect.stringMatching(/^- SHOP-\d+: Show delivery dates on the order page \(practice\)$/u),
    ]);
    expect(draft.note).toContain("Nothing was written.");

    const request = await act<AgentRequestAnswer>("askForException", {
      versionName: NEWER,
      findingId: check.findings[2]?.id,
      reason: REASON,
    });
    expect(request.note).toContain("Only a person who administers SHOP");
    const after = await act<AgentCheck>("checkVersion", { versionName: NEWER });
    expect(after.openRequests).toMatchObject([{ reason: REASON, askedBy: "you" }]);
    expect(after.findings).toHaveLength(3);
  });

  it("takes the project from the open issue when the context names only that", async () => {
    await addPracticeData();

    const list = await act<AgentVersionList>("listVersions", {
      context: { jira: { issueKey: "SHOP-1" } },
    });

    expect(list.project).toBe("SHOP");
  });

  it("asks as the person Atlassian names, whatever the model sends", async () => {
    await addPracticeData();
    const check = await act<AgentCheck>("checkVersion", { versionName: NEWER });

    await act("askForException", {
      versionName: NEWER,
      findingId: check.findings[0]?.id,
      reason: REASON,
      accountId: "somebody-else",
    });

    const stored = await site.ports.decisionArchive.listEveryDecision();
    expect(stored.map(({ decision }) => decision.accountId)).toEqual(["member"]);
  });

  it("learns nothing about a project the person may not see", async () => {
    await addPracticeData();
    const hidden = { error: "SHOP does not exist, or you may not see it." };

    for (const action of ["listVersions", "checkVersion", "draftReleaseNotes"]) {
      expect(await act(action, { versionName: NEWER }, "stranger"), action).toEqual(hidden);
    }
    expect(await act("listVersions", {}, null)).toEqual({
      error: "ShipGate needs to know who is asking. Sign in and try again.",
    });
  });

  it("cannot decide anything, even for a person who administers the project", async () => {
    const data = await addPracticeData();
    const check = await act<AgentCheck>("checkVersion", { versionName: NEWER }, "admin");
    const inputs = { versionName: NEWER, reason: REASON, accept: true, decision: "accept" };

    for (const action of ["listVersions", "checkVersion", "draftReleaseNotes"]) {
      await act(action, inputs, "admin");
    }
    for (const { id } of check.findings) {
      await act("askForException", { ...inputs, findingId: id }, "admin");
    }
    for (const action of ["acceptException", "declineRequest", "undoException"]) {
      expect(await act(action, inputs, "admin")).toMatchObject({ error: { code: "NOT_FOUND" } });
    }

    const stored = await site.ports.decisionArchive.listEveryDecision();
    expect(stored).toHaveLength(3);
    expect(stored.every(({ entryId }) => entryId.startsWith("request:"))).toBe(true);
    for (const { key } of data.issues) {
      expect(site.readComments(key)).toEqual([]);
    }
    expect(await site.ports.jira.listUnreleasedVersions("SHOP")).toHaveLength(2);
  });
});

describe("the local server", () => {
  it("says it is up", async () => {
    expect(await (await fetch(`${baseUrl}/health`)).json()).toEqual({ status: "ok" });
  });

  it.each([
    ["/api/resolvers/constructor", {}, "NOT_FOUND"],
    ["/api/actions/nothing", {}, "NOT_FOUND"],
    ["/api/actions/listVersions", "{", "INVALID_JSON"],
    ["/api/actions/checkVersion", { payload: "x".repeat(513 * 1024) }, "PAYLOAD_TOO_LARGE"],
  ])("refuses a bad request to %s", async (path, body, code) => {
    expect(await post(path, body)).toMatchObject({ error: { code } });
  });
});
