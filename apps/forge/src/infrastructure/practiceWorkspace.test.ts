import { NeedsAuthenticationError } from "@forge/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createDocument, createParagraph } from "@/lib/adfBuilder";
import { asObject } from "@/lib/json";

import { createPracticeWorkspace } from "./practiceWorkspace";
import { answerWith, atlassian, json } from "./stubbedAtlassian";

vi.mock("@forge/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@forge/api")>()),
  default: (await import("./stubbedAtlassian")).createStubbedApi(),
}));

const BODY = createDocument(createParagraph("Practice"));
const TYPES = "/rest/api/3/issue/createmeta/10000/issuetypes";
const TRANSITIONS = "/rest/api/3/issue/SHOP-1/transitions";
const workspace = createPracticeWorkspace();

beforeEach(() => {
  atlassian.requests.length = 0;
});

const identities = (): string[] => atlassian.requests.map(({ identity }) => identity);
const posted = (): unknown[] =>
  atlassian.requests.filter(({ method }) => method === "POST").map(({ body }) => body);

function createTransition(id: string, statusId: string, category = "indeterminate"): object {
  return { id, to: { id: statusId, statusCategory: { key: category } } };
}

describe("what the project can hold", () => {
  it("picks an ordinary issue on a site in another language and finds Fix versions", async () => {
    answerWith({
      [`${TYPES}/2?`]: (request) =>
        request.path.includes("startAt=0")
          ? json({ fields: [{ fieldId: "summary" }], total: 2 })
          : json({ results: [{ key: "fixVersions" }], total: 2 }),
      [TYPES]: json({
        issueTypes: [
          { id: "9", name: "Sub-task", subtask: true },
          { id: "1", name: "에픽", subtask: false, hierarchyLevel: 1 },
          { id: "2", name: "작업", subtask: false, hierarchyLevel: 0 },
        ],
      }),
    });

    expect(await workspace.describeProject("10000")).toEqual({
      issueTypeId: "2",
      hasReleases: true,
    });
    expect(identities().every((identity) => identity === "user")).toBe(true);
  });

  it("says so when releases are switched off", async () => {
    answerWith({
      [`${TYPES}/3?`]: json({ fields: [{ fieldId: "summary" }], total: 1 }),
      [TYPES]: json({ issueTypes: [{ id: "3", name: "Task", subtask: false }] }),
    });

    expect(await workspace.describeProject("10000")).toEqual({
      issueTypeId: "3",
      hasReleases: false,
    });
  });

  it("stops when the person can create no issue there", async () => {
    answerWith({ [TYPES]: json({ issueTypes: [] }) });

    await expect(workspace.describeProject("10000")).rejects.toThrow("Choose another one.");
  });
});

describe("creating practice data", () => {
  it("creates a version, an issue and a labelled page, all as the person", async () => {
    answerWith({
      "/rest/api/3/version": json({ id: "7" }, 201),
      "/rest/api/3/issue": json({ id: "88", key: "SHOP-8" }, 201),
      "/wiki/api/v2/pages": json({ id: "77" }),
      "/wiki/rest/api/content/77/label": json({ results: [] }),
    });

    expect(await workspace.createVersion("10000", "1.4.0 (practice)")).toEqual({ id: "7" });
    expect(
      await workspace.createIssue({
        projectId: "10000",
        issueTypeId: "3",
        summary: "Pay",
        description: BODY,
        versionId: "7",
      }),
    ).toEqual({ id: "88", key: "SHOP-8" });
    await workspace.createIssue({
      projectId: "10000",
      issueTypeId: "3",
      summary: "Outside",
      description: BODY,
      versionId: null,
    });
    expect(await workspace.createPage("5", "Release notes", BODY)).toEqual({ id: "77" });
    await workspace.labelPage("77", "release-notes");

    expect(identities().every((identity) => identity === "user")).toBe(true);
    expect(posted()).toEqual([
      { projectId: 10000, name: "1.4.0 (practice)", description: "Practice data of ShipGate." },
      {
        fields: {
          project: { id: "10000" },
          issuetype: { id: "3" },
          summary: "Pay",
          description: BODY,
          fixVersions: [{ id: "7" }],
        },
      },
      {
        fields: {
          project: { id: "10000" },
          issuetype: { id: "3" },
          summary: "Outside",
          description: BODY,
        },
      },
      {
        spaceId: "5",
        status: "current",
        title: "Release notes",
        body: { representation: "atlas_doc_format", value: JSON.stringify(BODY) },
      },
      [{ prefix: "global", name: "release-notes" }],
    ]);
  });

  it("repeats what Confluence said when it refuses a page", async () => {
    answerWith({
      "/wiki/api/v2/pages": json({ errors: [{ title: "A page with this title exists" }] }, 400),
    });

    await expect(workspace.createPage("5", "Release notes", BODY)).rejects.toThrow(
      'Could not create the page "Release notes". A page with this title exists',
    );
  });

  it("links the blocker so that the other issue is blocked, and reads it back", async () => {
    answerWith({
      "/rest/api/3/issueLinkType": json({
        issueLinkTypes: [
          { id: "1", name: "Relates", inward: "relates to" },
          { id: "2", name: "Blockiert", inward: "is blocked by" },
        ],
      }),
      "/rest/api/3/issueLink": new Response(null, { status: 201 }),
      "/rest/api/3/issue/SHOP-2?fields=issuelinks": json({
        key: "SHOP-2",
        fields: {
          issuelinks: [
            { type: { inward: "is blocked by" }, inwardIssue: { key: "SHOP-1", fields: {} } },
          ],
        },
      }),
    });

    await workspace.linkBlocker("SHOP-1", "SHOP-2");

    expect(posted()).toEqual([
      { type: { id: "2" }, inwardIssue: { key: "SHOP-1" }, outwardIssue: { key: "SHOP-2" } },
    ]);
  });

  it("stops when Jira recorded the link the other way round", async () => {
    answerWith({
      "/rest/api/3/issueLinkType": json({ issueLinkTypes: [{ id: "2", name: "Blocks" }] }),
      "/rest/api/3/issueLink": new Response(null, { status: 201 }),
      "/rest/api/3/issue/SHOP-2?fields=issuelinks": json({
        key: "SHOP-2",
        fields: {
          issuelinks: [{ type: { name: "Blocks" }, outwardIssue: { key: "SHOP-1" } }],
        },
      }),
    });

    await expect(workspace.linkBlocker("SHOP-1", "SHOP-2")).rejects.toThrow(
      "did not record that SHOP-1 blocks SHOP-2",
    );
  });

  it("stops when the site has no link that blocks", async () => {
    answerWith({ "/rest/api/3/issueLinkType": json({ issueLinkTypes: [] }) });

    await expect(workspace.linkBlocker("SHOP-1", "SHOP-2")).rejects.toThrow('no "Blocks" link');
  });
});

describe("moving an issue to done", () => {
  const STATUS = "/rest/api/3/issue/SHOP-1?fields=status";

  /** A workflow as a table: the transitions on offer in each status. */
  function answerWorkflow(workflow: Record<string, object[]>): void {
    let status = "todo";
    answerWith({
      [STATUS]: json({ fields: { status: { id: status } } }),
      [TRANSITIONS]: (request) => {
        if (request.method === "GET") {
          return json({ transitions: workflow[status] ?? [] });
        }
        const id = asObject(asObject(request.body).transition).id;
        const taken = (workflow[status] ?? []).map(asObject).find((t) => t.id === id);
        status = String(asObject(taken?.to).id);
        return new Response(null, { status: 204 });
      },
    });
  }

  it("takes the transition that ends in done, whatever it is called", async () => {
    answerWorkflow({
      todo: [createTransition("1", "doing"), createTransition("2", "shipped", "done")],
    });

    await workspace.completeIssue("SHOP-1");

    expect(posted()).toEqual([{ transition: { id: "2" } }]);
    expect(identities().every((identity) => identity === "user")).toBe(true);
  });

  it("walks through statuses it has not seen until done is on offer", async () => {
    answerWorkflow({
      todo: [createTransition("1", "todo"), createTransition("2", "doing")],
      doing: [createTransition("9", "todo"), createTransition("3", "review")],
      review: [createTransition("4", "shipped", "done")],
    });

    await workspace.completeIssue("SHOP-1");

    expect(posted()).toEqual([
      { transition: { id: "2" } },
      { transition: { id: "3" } },
      { transition: { id: "4" } },
    ]);
  });

  it("gives up after three detours with a message that says what to do", async () => {
    answerWorkflow({
      todo: [createTransition("1", "a")],
      a: [createTransition("2", "b")],
      b: [createTransition("3", "c")],
      c: [createTransition("4", "d")],
    });

    await expect(workspace.completeIssue("SHOP-1")).rejects.toThrow(
      "choose a project with a simpler workflow",
    );
    expect(posted()).toHaveLength(3);
  });

  it("gives up when there is nowhere left to go", async () => {
    answerWorkflow({ todo: [createTransition("1", "todo")] });

    await expect(workspace.completeIssue("SHOP-1")).rejects.toThrow("could not move SHOP-1");
    expect(posted()).toHaveLength(0);
  });
});

describe("removing practice data", () => {
  it("removes a version with removeAndSwap and an empty body object", async () => {
    answerWith({ "/rest/api/3/version/7/removeAndSwap": new Response(null, { status: 204 }) });

    await workspace.deleteVersion("7");

    expect(atlassian.requests).toEqual([
      {
        identity: "app",
        method: "POST",
        path: "/rest/api/3/version/7/removeAndSwap",
        body: {},
      },
    ]);
  });

  it("removes as the app, then as the person, and is content when it is already gone", async () => {
    const statuses = [204, 403, 204, 404, 404, 500];
    atlassian.answer = () => new Response(null, { status: statuses.shift() ?? 418 });
    const taken = (): string[] => atlassian.requests.splice(0).map(({ identity }) => identity);

    await workspace.deletePage("77");
    expect(taken()).toEqual(["app"]);
    await workspace.deleteIssue("88");
    expect(taken()).toEqual(["app", "user"]);
    await workspace.deletePage("78");
    expect(taken()).toEqual(["app", "user"]);
    await expect(workspace.deletePage("79")).rejects.toThrow("status 500");
  });

  it("lets a request for consent through", async () => {
    atlassian.answer = ({ identity }) =>
      identity === "app"
        ? json({}, 403)
        : new NeedsAuthenticationError("Consent", "atlassian-token-service-key");

    await expect(workspace.deleteIssue("88")).rejects.toThrow(NeedsAuthenticationError);
  });

  it("offers the Confluence spaces the person sees", async () => {
    answerWith({
      "/wiki/api/v2/spaces": json({ results: [{ id: "5", key: "TEAM", name: "Team" }] }),
    });

    expect(await workspace.listSpaces()).toEqual([{ id: "5", key: "TEAM", name: "Team" }]);
    expect(identities()).toEqual(["user"]);
  });
});
