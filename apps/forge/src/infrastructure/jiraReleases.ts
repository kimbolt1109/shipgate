import {
  MAX_ISSUES,
  readVersionIssue,
  type IssueList,
  type JiraReleasesPort,
  type Project,
  type ProjectAccess,
  type Version,
  type VersionIssue,
} from "@shipgate/core";
import api, { route } from "@forge/api";

import { asList, asObject, asText, readPath, type JsonObject } from "@/lib/json";

import { isRefusal, readJson } from "./atlassianResponse";

const JSON_HEADERS = { Accept: "application/json", "Content-Type": "application/json" };
const VERSION_PAGE_SIZE = 50;
const ISSUE_PAGE_SIZE = 100;
/** Jira takes no more ids than this to reconcile its search with. */
const MAX_RECONCILED = 50;
/** The three people are the only way to a name without the scope to read users. */
const ISSUE_FIELDS = [
  "summary",
  "status",
  "issuelinks",
  "labels",
  "issuetype",
  "assignee",
  "reporter",
  "creator",
];
const PERSON_FIELDS = ["assignee", "reporter", "creator"];

export function createJiraReleases(): JiraReleasesPort {
  return {
    findProject: async (projectKey) => {
      try {
        const project = await readJson(
          api.asApp().requestJira(route`/rest/api/3/project/${projectKey}`),
          `read the project ${projectKey}`,
        );
        const { id, key, name } = asObject(project);
        return { id: asText(id), key: asText(key), name: asText(name) };
      } catch (error) {
        if (isRefusal(error, 404)) {
          return null;
        }
        throw error;
      }
    },

    getAccess: async (project, accountId) => {
      try {
        return await askAboutAccount(project, accountId);
      } catch (error) {
        if (isRefusal(error, 401, 403)) {
          return askAsThePerson(project);
        }
        throw error;
      }
    },

    listUnreleasedVersions: async (projectKey) => {
      const found: JsonObject[] = [];
      let isLast = false;
      while (!isLast) {
        const page = asObject(
          await readJson(
            api
              .asApp()
              .requestJira(
                route`/rest/api/3/project/${projectKey}/version?status=unreleased&orderBy=-sequence&startAt=${String(found.length)}&maxResults=${String(VERSION_PAGE_SIZE)}`,
              ),
            `read the versions of ${projectKey}`,
          ),
        );
        const values = asList(page.values).map(asObject);
        found.push(...values);
        isLast = page.isLast !== false || values.length === 0;
      }
      return found.filter((version) => version.archived !== true).map(toVersion);
    },

    findVersion: async (project, versionId) => {
      try {
        const version = asObject(
          await readJson(
            api.asApp().requestJira(route`/rest/api/3/version/${versionId}`),
            "read this version",
          ),
        );
        return String(version.projectId) === project.id ? toVersion(version) : null;
      } catch (error) {
        if (isRefusal(error, 404)) {
          return null;
        }
        throw error;
      }
    },

    listIssues: async (versionId, knownIssueIds) => {
      const reconciled = knownIssueIds.map(Number).slice(0, MAX_RECONCILED);
      try {
        return await searchIssues(versionId, reconciled);
      } catch (error) {
        // An id that no longer exists makes Jira refuse the whole search.
        if (reconciled.length > 0 && isRefusal(error, 400)) {
          return searchIssues(versionId, []);
        }
        throw error;
      }
    },

    addComment: async (issueKey, body) => {
      await readJson(
        api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
          method: "POST",
          headers: JSON_HEADERS,
          body: JSON.stringify({ body }),
        }),
        `comment on ${issueKey}`,
      );
    },
  };
}

async function askAboutAccount(project: Project, accountId: string): Promise<ProjectAccess> {
  const projectId = Number(project.id);
  const answer = await readJson(
    api.asApp().requestJira(route`/rest/api/3/permissions/check`, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({
        accountId,
        projectPermissions: [
          { projects: [projectId], permissions: ["BROWSE_PROJECTS", "ADMINISTER_PROJECTS"] },
        ],
      }),
    }),
    `check who may use ${project.key}`,
  );
  const grants = asList(asObject(answer).projectPermissions).map(asObject);
  const isGranted = (permission: string): boolean =>
    grants.some(
      (grant) => grant.permission === permission && asList(grant.projects).includes(projectId),
    );
  return {
    canBrowse: isGranted("BROWSE_PROJECTS"),
    canAdminister: isGranted("ADMINISTER_PROJECTS"),
  };
}

/** For sites that do not let the app ask about other people. */
async function askAsThePerson({ key }: Project): Promise<ProjectAccess> {
  try {
    const answer = await readJson(
      api
        .asUser()
        .requestJira(
          route`/rest/api/3/mypermissions?projectKey=${key}&permissions=${"BROWSE_PROJECTS,ADMINISTER_PROJECTS"}`,
        ),
      `check who may use ${key}`,
    );
    const isGranted = (permission: string): boolean =>
      readPath(answer, "permissions", permission).havePermission === true;
    return {
      canBrowse: isGranted("BROWSE_PROJECTS"),
      canAdminister: isGranted("ADMINISTER_PROJECTS"),
    };
  } catch (error) {
    if (isRefusal(error, 404)) {
      return { canBrowse: false, canAdminister: false };
    }
    throw error;
  }
}

async function searchIssues(
  versionId: string,
  reconcileIssues: readonly number[],
): Promise<IssueList> {
  const issues: VersionIssue[] = [];
  const people = new Map<string, string>();
  let nextPageToken = "";
  do {
    const page = asObject(
      await readJson(
        api.asApp().requestJira(route`/rest/api/3/search/jql`, {
          method: "POST",
          headers: JSON_HEADERS,
          body: JSON.stringify({
            jql: `fixVersion = ${versionId} ORDER BY key`,
            fields: ISSUE_FIELDS,
            maxResults: ISSUE_PAGE_SIZE,
            ...(nextPageToken === "" ? {} : { nextPageToken }),
            ...(reconcileIssues.length === 0 ? {} : { reconcileIssues }),
          }),
        }),
        "read the issues of this version",
      ),
    );
    for (const issue of asList(page.issues)) {
      issues.push(readVersionIssue(issue));
      addPeople(people, readPath(issue, "fields"));
    }
    nextPageToken = asText(page.nextPageToken);
  } while (nextPageToken !== "" && issues.length < MAX_ISSUES);

  return {
    issues: issues.slice(0, MAX_ISSUES),
    hasMore: issues.length > MAX_ISSUES || nextPageToken !== "",
    people,
  };
}

function addPeople(people: Map<string, string>, fields: JsonObject): void {
  for (const field of PERSON_FIELDS) {
    const { accountId, displayName } = asObject(fields[field]);
    if (asText(accountId) !== "" && asText(displayName) !== "") {
      people.set(asText(accountId), asText(displayName));
    }
  }
}

function toVersion({ id, name, releaseDate }: JsonObject): Version {
  return { id: asText(id), name: asText(name), releaseDate: asText(releaseDate) || null };
}
