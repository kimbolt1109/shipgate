import {
  InvalidInputError,
  readVersionIssue,
  SourceUnavailableError,
  type PracticeTarget,
} from "@shipgate/core";
import api, { route, type APIResponse } from "@forge/api";

import type { NewIssue, PracticeWorkspacePort } from "@/domain/practiceData";
import { asList, asObject, asText, readPath, type JsonObject } from "@/lib/json";

import { isRefusal, readJson } from "./atlassianResponse";

type Identity = ReturnType<typeof api.asApp> | ReturnType<typeof api.asUser>;

const PREFERRED_ISSUE_TYPES = ["Task", "Story"];
const JSON_HEADERS = { Accept: "application/json", "Content-Type": "application/json" };
const FIELD_PAGE_SIZE = 50;
/** How many steps through a workflow are tried before giving up on reaching "done". */
const MAX_DETOURS = 3;

export function createPracticeWorkspace(): PracticeWorkspacePort {
  return {
    listSpaces: async () => {
      const answer = await readJson(
        api.asUser().requestConfluence(route`/wiki/api/v2/spaces?status=current&limit=250`),
        "list your Confluence spaces",
      );
      return readTargets(asObject(answer).results);
    },

    describeProject: async (projectId) => {
      const issueTypeId = await findIssueType(projectId);
      return { issueTypeId, hasReleases: await hasFixVersions(projectId, issueTypeId) };
    },

    createVersion: async (projectId, name) => {
      const version = await postAsUser(
        route`/rest/api/3/version`,
        {
          projectId: Number(projectId),
          name,
          description: "Practice data of ShipGate.",
        },
        `create the version "${name}"`,
      );
      return { id: asText(asObject(version).id) };
    },

    createIssue: async (issue) => {
      const created = await postAsUser(
        route`/rest/api/3/issue`,
        describeNewIssue(issue),
        `create the issue "${issue.summary}"`,
      );
      const { id, key } = asObject(created);
      return { id: asText(id), key: asText(key) };
    },

    linkBlocker: async (blockerKey, blockedKey) => {
      const typeId = await findBlockingLinkType();
      await postAsUser(
        route`/rest/api/3/issueLink`,
        {
          type: { id: typeId },
          inwardIssue: { key: blockerKey },
          outwardIssue: { key: blockedKey },
        },
        `link ${blockerKey} to ${blockedKey}`,
      );
      // Which end is which is easy to get wrong, so it is read back the way the check reads it.
      const blocked = await readJson(
        api.asUser().requestJira(route`/rest/api/3/issue/${blockedKey}?fields=issuelinks`),
        `read the links of ${blockedKey}`,
      );
      if (!readVersionIssue(blocked).blockers.some((blocker) => blocker.key === blockerKey)) {
        throw new SourceUnavailableError(
          `Jira did not record that ${blockerKey} blocks ${blockedKey}. Remove the practice data, then add it again.`,
        );
      }
    },

    completeIssue: async (issueKey) => {
      const issue = await readJson(
        api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=status`),
        `read the status of ${issueKey}`,
      );
      const visited = new Set([asText(readPath(issue, "fields", "status").id)]);
      for (let detour = 0; detour <= MAX_DETOURS; detour += 1) {
        const transitions = await listTransitions(issueKey);
        const done = transitions.find((transition) => transition.category === "done");
        if (done !== undefined) {
          await moveIssue(issueKey, done.id);
          return;
        }
        const next = transitions.find((transition) => !visited.has(transition.statusId));
        if (detour === MAX_DETOURS || next === undefined) {
          break;
        }
        await moveIssue(issueKey, next.id);
        visited.add(next.statusId);
      }
      throw new InvalidInputError(
        `ShipGate could not move ${issueKey} to done with this project's workflow. Remove the practice data, then choose a project with a simpler workflow.`,
      );
    },

    createPage: async (spaceId, title, body) => {
      const page = await readJson(
        api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
          method: "POST",
          headers: JSON_HEADERS,
          body: JSON.stringify({
            spaceId,
            status: "current",
            title,
            body: { representation: "atlas_doc_format", value: JSON.stringify(body) },
          }),
        }),
        `create the page "${title}"`,
      );
      return { id: asText(asObject(page).id) };
    },

    labelPage: async (pageId, label) => {
      await readJson(
        api.asUser().requestConfluence(route`/wiki/rest/api/content/${pageId}/label`, {
          method: "POST",
          headers: JSON_HEADERS,
          body: JSON.stringify([{ prefix: "global", name: label }]),
        }),
        "label a practice page",
      );
    },

    deleteIssue: (issueId) =>
      removeAsAppOrUser(
        (identity) =>
          identity.requestJira(route`/rest/api/3/issue/${issueId}`, { method: "DELETE" }),
        "remove a practice issue",
      ),

    deleteVersion: (versionId) =>
      removeAsAppOrUser(
        (identity) =>
          identity.requestJira(route`/rest/api/3/version/${versionId}/removeAndSwap`, {
            method: "POST",
            headers: JSON_HEADERS,
            body: "{}",
          }),
        "remove a practice version",
      ),

    deletePage: (pageId) =>
      removeAsAppOrUser(
        (identity) =>
          identity.requestConfluence(route`/wiki/api/v2/pages/${pageId}`, { method: "DELETE" }),
        "remove a practice page",
      ),
  };
}

async function postAsUser(
  path: ReturnType<typeof route>,
  body: object,
  action: string,
): Promise<unknown> {
  return readJson(
    api
      .asUser()
      .requestJira(path, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body) }),
    action,
  );
}

function describeNewIssue(issue: NewIssue): object {
  const { projectId, issueTypeId, summary, description, versionId } = issue;
  return {
    fields: {
      project: { id: projectId },
      issuetype: { id: issueTypeId },
      summary,
      description,
      ...(versionId === null ? {} : { fixVersions: [{ id: versionId }] }),
    },
  };
}

async function findIssueType(projectId: string): Promise<string> {
  const answer = await readJson(
    api.asUser().requestJira(route`/rest/api/3/issue/createmeta/${projectId}/issuetypes`),
    "read what this project can hold",
  );
  // Names are translated on a site in another language, but levels are not. An epic has level 1.
  const types = asList(asObject(answer).issueTypes)
    .map(asObject)
    .filter((type) => type.subtask !== true && (type.hierarchyLevel ?? 0) === 0);
  const type =
    PREFERRED_ISSUE_TYPES.map((name) => types.find((candidate) => candidate.name === name)).find(
      (candidate) => candidate !== undefined,
    ) ?? types[0];
  if (type === undefined) {
    throw new InvalidInputError("You cannot create issues in this project. Choose another one.");
  }
  return asText(type.id);
}

/** A project without releases has no "Fix versions" on its create screen. */
async function hasFixVersions(projectId: string, issueTypeId: string): Promise<boolean> {
  let start = 0;
  for (;;) {
    const page = asObject(
      await readJson(
        api
          .asUser()
          .requestJira(
            route`/rest/api/3/issue/createmeta/${projectId}/issuetypes/${issueTypeId}?startAt=${String(start)}&maxResults=${String(FIELD_PAGE_SIZE)}`,
          ),
        "read the create screen of this project",
      ),
    );
    const fields = asList(page.fields ?? page.results).map(asObject);
    if (fields.some(({ fieldId, key }) => fieldId === "fixVersions" || key === "fixVersions")) {
      return true;
    }
    start += fields.length;
    const total = typeof page.total === "number" ? page.total : 0;
    if (fields.length === 0 || start >= total) {
      return false;
    }
  }
}

async function findBlockingLinkType(): Promise<string> {
  const answer = await readJson(
    api.asUser().requestJira(route`/rest/api/3/issueLinkType`),
    "read the kinds of links this site has",
  );
  const type = asList(asObject(answer).issueLinkTypes).map(asObject).find(isBlockingType);
  if (type === undefined) {
    throw new InvalidInputError(
      'This site has no "Blocks" link. Switch on issue linking in the settings of Jira, remove the practice data, then add it again.',
    );
  }
  return asText(type.id);
}

/** The same rule by which the check recognises a blocker. */
function isBlockingType({ name, inward }: JsonObject): boolean {
  return (
    asText(name).toLowerCase() === "blocks" || asText(inward).toLowerCase().includes("blocked by")
  );
}

async function listTransitions(
  issueKey: string,
): Promise<{ id: string; statusId: string; category: string }[]> {
  const answer = await readJson(
    api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`),
    `read where ${issueKey} can move`,
  );
  return asList(asObject(answer).transitions)
    .map(asObject)
    .map((transition) => ({
      id: asText(transition.id),
      statusId: asText(readPath(transition, "to").id),
      category: asText(readPath(transition, "to", "statusCategory").key),
    }));
}

async function moveIssue(issueKey: string, transitionId: string): Promise<void> {
  await postAsUser(
    route`/rest/api/3/issue/${issueKey}/transitions`,
    { transition: { id: transitionId } },
    `move ${issueKey}`,
  );
}

function readTargets(values: unknown): PracticeTarget[] {
  return asList(values)
    .map(asObject)
    .map(({ id, key, name }) => ({ id: asText(id), key: asText(key), name: asText(name) }));
}

/** Whoever removes practice data may not own it, so the app tries first. Gone is good. */
async function removeAsAppOrUser(
  request: (identity: Identity) => Promise<APIResponse>,
  action: string,
): Promise<void> {
  try {
    await readJson(request(api.asApp()), action);
  } catch (error) {
    if (!isRefusal(error, 401, 403, 404)) {
      throw error;
    }
    try {
      await readJson(request(api.asUser()), action);
    } catch (userError) {
      if (!isRefusal(userError, 404)) {
        throw userError;
      }
    }
  }
}
