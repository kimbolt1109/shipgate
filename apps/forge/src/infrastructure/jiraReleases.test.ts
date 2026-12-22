import { MAX_ISSUES } from "@shipgate/core";
import { NeedsAuthenticationError } from "@forge/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createParagraph, createDocument } from "@/lib/adfBuilder";
import { asObject } from "@/lib/json";

import { createJiraReleases } from "./jiraReleases";
import { answerWith, atlassian, json } from "./stubbedAtlassian";

vi.mock("@forge/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@forge/api")>()),
  default: (await import("./stubbedAtlassian")).createStubbedApi(),
}));

const PROJECT = { id: "10000", key: "SHOP", name: "Online shop" };
const CHECK = "/rest/api/3/permissions/check";
const SEARCH = "/rest/api/3/search/jql";
const VERSIONS = "/rest/api/3/project/SHOP/version";
const jira = createJiraReleases();

beforeEach(() => {
  atlassian.requests.length = 0;
});

function describeIssue(number: number, extra: object = {}): object {
  return {
    id: String(number),
    key: `SHOP-${String(number)}`,
    fields: { summary: "Pay", status: { name: "Fertig", statusCategory: { key: "done" } } },
    ...extra,
  };
}

/** Hands out `total` issues in pages of a hundred, as Jira's search does. */
function answerSearchWith(total: number): void {
  answerWith({
    [SEARCH]: (request) => {
      const start = Number(asObject(request.body).nextPageToken ?? 0);
      const count = Math.min(100, total - start);
      const next = start + count;
      return json({
        issues: Array.from({ length: count }, (_, index) => describeIssue(start + index + 1)),
        ...(next < total ? { nextPageToken: String(next) } : {}),
      });
    },
  });
}

describe("projects and who may use them", () => {
  const SEARCH_PROJECTS = "/rest/api/3/project/search";
  const page = (values: object[], isLast = true): Response => json({ values, isLast });
  const business = { id: "3", key: "HR", name: "People", projectTypeKey: "business" };
  const software = { id: "4", key: "WEB", name: "Web shop", projectTypeKey: "software" };
  const secret = { id: "5", key: "SECRET", name: "Secret", projectTypeKey: "software" };

  it("lists every page of projects the account may browse, software first", async () => {
    answerWith({
      [`${SEARCH_PROJECTS}?orderBy=name&startAt=0`]: page([business, secret], false),
      [`${SEARCH_PROJECTS}?orderBy=name&startAt=2`]: page([software]),
      [CHECK]: json({ projectPermissions: [{ permission: "BROWSE_PROJECTS", projects: [3, 4] }] }),
    });

    expect((await jira.listProjects("them")).map(({ key }) => key)).toEqual(["WEB", "HR"]);
    expect(atlassian.requests.map(({ identity }) => identity)).toEqual(["app", "app", "app"]);
    expect(atlassian.requests.at(-1)?.body).toMatchObject({ accountId: "them" });
  });

  it("lists what the person sees when Jira will not tell the app about others", async () => {
    answerWith({
      [SEARCH_PROJECTS]: ({ identity }) =>
        page(identity === "app" ? [software, secret] : [software]),
      [CHECK]: json({ errorMessages: ["Admins only"] }, 403),
    });

    expect((await jira.listProjects("me")).map(({ key }) => key)).toEqual(["WEB"]);
  });

  it("asks nothing about permissions when there is no project", async () => {
    answerWith({ [SEARCH_PROJECTS]: page([]) });

    expect(await jira.listProjects("me")).toEqual([]);
  });

  it("reads a project as the app, and calls a hidden one missing", async () => {
    answerWith({
      "/rest/api/3/project/SHOP": json({ ...PROJECT, style: "next-gen" }),
      "/rest/api/3/project/NOPE": json({ errorMessages: ["No project"] }, 404),
    });

    expect(await jira.findProject("SHOP")).toEqual(PROJECT);
    expect(await jira.findProject("NOPE")).toBeNull();
    expect(atlassian.requests.map(({ identity }) => identity)).toEqual(["app", "app"]);
  });

  it("asks Jira what another account may do in the project", async () => {
    answerWith({
      [CHECK]: json({
        projectPermissions: [{ permission: "BROWSE_PROJECTS", issues: [], projects: [10000] }],
      }),
    });

    expect(await jira.getAccess(PROJECT, "them")).toEqual({
      canBrowse: true,
      canAdminister: false,
    });
    expect(atlassian.requests).toEqual([
      {
        identity: "app",
        method: "POST",
        path: CHECK,
        body: {
          accountId: "them",
          globalPermissions: ["ADMINISTER"],
          projectPermissions: [
            { projects: [10000], permissions: ["BROWSE_PROJECTS", "ADMINISTER_PROJECTS"] },
          ],
        },
      },
    ]);
  });

  it("counts a Jira admin as an admin of every project, as Jira does for versions", async () => {
    answerWith({
      [CHECK]: json({
        projectPermissions: [{ permission: "BROWSE_PROJECTS", projects: [10000] }],
        globalPermissions: ["ADMINISTER"],
      }),
    });

    expect(await jira.getAccess(PROJECT, "boss")).toEqual({ canBrowse: true, canAdminister: true });
  });

  it.each([401, 403])(
    "asks as the person when Jira will not tell the app about others (%i)",
    async (status) => {
      answerWith({
        [CHECK]: json({ errorMessages: ["Admins only"] }, status),
        "/rest/api/3/mypermissions?projectKey=SHOP&permissions=BROWSE_PROJECTS,ADMINISTER_PROJECTS,ADMINISTER":
          json({
            permissions: {
              BROWSE_PROJECTS: { havePermission: true },
              ADMINISTER_PROJECTS: { havePermission: true },
            },
          }),
      });

      expect(await jira.getAccess(PROJECT, "me")).toEqual({
        canBrowse: true,
        canAdminister: true,
      });
      expect(atlassian.requests.at(-1)?.identity).toBe("user");
    },
  );

  it("gives no access to a project the person cannot find", async () => {
    answerWith({
      [CHECK]: json({}, 403),
      "/rest/api/3/mypermissions": json({ errorMessages: ["No project"] }, 404),
    });

    expect(await jira.getAccess(PROJECT, "me")).toEqual({
      canBrowse: false,
      canAdminister: false,
    });
  });

  it("lets a request for consent through", async () => {
    answerWith({
      [CHECK]: json({}, 403),
      "/rest/api/3/mypermissions": new NeedsAuthenticationError("Consent", "service"),
    });

    await expect(jira.getAccess(PROJECT, "me")).rejects.toThrow(NeedsAuthenticationError);
  });
});

describe("versions", () => {
  it("reads every page of the unreleased ones, newest first, and drops the archived", async () => {
    answerWith({
      [VERSIONS]: (request) =>
        request.path.includes("startAt=0")
          ? json({
              isLast: false,
              values: [
                { id: "2", name: "1.4.0", releaseDate: "2027-01-01" },
                { id: "3", name: "old", archived: true },
              ],
            })
          : json({ isLast: true, values: [{ id: "1", name: "1.3.0" }] }),
    });

    expect(await jira.listUnreleasedVersions("SHOP")).toEqual([
      { id: "2", name: "1.4.0", releaseDate: "2027-01-01" },
      { id: "1", name: "1.3.0", releaseDate: null },
    ]);
    expect(atlassian.requests.map(({ path }) => path)).toEqual([
      `${VERSIONS}?status=unreleased&orderBy=-sequence&startAt=0&maxResults=50`,
      `${VERSIONS}?status=unreleased&orderBy=-sequence&startAt=2&maxResults=50`,
    ]);
  });

  it("gives a version only to the project it belongs to", async () => {
    answerWith({
      "/rest/api/3/version/7": json({ id: "7", name: "1.4.0", projectId: 10000 }),
      "/rest/api/3/version/8": json({ id: "8", name: "9.0", projectId: 99 }),
      "/rest/api/3/version/9": json({ errorMessages: ["Gone"] }, 404),
    });

    expect(await jira.findVersion(PROJECT, "7")).toMatchObject({ name: "1.4.0" });
    expect(await jira.findVersion(PROJECT, "8")).toBeNull();
    expect(await jira.findVersion(PROJECT, "9")).toBeNull();
  });

  it("does not take a broken Jira for a missing version", async () => {
    answerWith({ "/rest/api/3/version/7": json({}, 500) });

    await expect(jira.findVersion(PROJECT, "7")).rejects.toThrow(
      "Could not read this version. Atlassian answered with status 500. Wait a minute, then try again.",
    );
  });
});

describe("the issues of a version", () => {
  it("searches as the app, follows the page token and gathers the names", async () => {
    answerWith({
      [SEARCH]: (request) =>
        asObject(request.body).nextPageToken === undefined
          ? json({
              issues: [
                describeIssue(1, {
                  fields: {
                    summary: "Pay",
                    assignee: { accountId: "a", displayName: "Ada" },
                    reporter: { accountId: "b", displayName: "Bo" },
                    creator: null,
                  },
                }),
              ],
              nextPageToken: "next",
            })
          : json({ issues: [describeIssue(2)] }),
    });

    const { issues, hasMore, people } = await jira.listIssues("7", []);

    expect(issues.map(({ key, isDone }) => [key, isDone])).toEqual([
      ["SHOP-1", false],
      ["SHOP-2", true],
    ]);
    expect(hasMore).toBe(false);
    expect([...people]).toEqual([
      ["a", "Ada"],
      ["b", "Bo"],
    ]);
    expect(atlassian.requests[0]).toEqual({
      identity: "app",
      method: "POST",
      path: SEARCH,
      body: {
        jql: "fixVersion = 7 ORDER BY key",
        fields: [
          "summary",
          "status",
          "issuelinks",
          "labels",
          "issuetype",
          "assignee",
          "reporter",
          "creator",
        ],
        maxResults: 100,
      },
    });
    expect(atlassian.requests[1]?.body).toMatchObject({ nextPageToken: "next" });
  });

  it(`stops after ${String(MAX_ISSUES)} issues and says that there are more`, async () => {
    answerSearchWith(MAX_ISSUES + 1);

    const { issues, hasMore } = await jira.listIssues("7", []);

    expect(issues).toHaveLength(MAX_ISSUES);
    expect(hasMore).toBe(true);
    expect(atlassian.requests).toHaveLength(5);
  });

  it("does not claim more when the version holds exactly as many as are read", async () => {
    answerSearchWith(MAX_ISSUES);

    expect(await jira.listIssues("7", [])).toMatchObject({ hasMore: false });
  });

  it("names the known issues on every page, at most fifty of them", async () => {
    answerSearchWith(150);
    const known = Array.from({ length: 60 }, (_, index) => String(index + 1));

    await jira.listIssues("7", known);

    const named = atlassian.requests.map(({ body }) => asObject(body).reconcileIssues);
    expect(named).toEqual([known.slice(0, 50).map(Number), known.slice(0, 50).map(Number)]);
  });

  it("searches again without them when Jira answers 400", async () => {
    answerWith({
      [SEARCH]: (request) =>
        asObject(request.body).reconcileIssues === undefined
          ? json({ issues: [describeIssue(1)] })
          : json({ errorMessages: ["Unknown issue"] }, 400),
    });

    expect((await jira.listIssues("7", ["123"])).issues).toHaveLength(1);
    expect(atlassian.requests).toHaveLength(2);
  });

  it("passes a 400 on when no issue was named", async () => {
    answerWith({ [SEARCH]: json({ errorMessages: ["Bad JQL"] }, 400) });

    await expect(jira.listIssues("7", [])).rejects.toThrow("Bad JQL");
    expect(atlassian.requests).toHaveLength(1);
  });
});

describe("comments", () => {
  it("are written as the person, never as the app", async () => {
    const body = createDocument(createParagraph("Accepted"));
    answerWith({ "/rest/api/3/issue/SHOP-1/comment": json({ id: "1" }, 201) });

    await jira.addComment("SHOP-1", body);

    expect(atlassian.requests).toEqual([
      {
        identity: "user",
        method: "POST",
        path: "/rest/api/3/issue/SHOP-1/comment",
        body: { body },
      },
    ]);
  });
});
