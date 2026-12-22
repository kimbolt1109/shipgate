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

type Identity = ReturnType<typeof api.asApp> | ReturnType<typeof api.asUser>;

const JSON_HEADERS = { Accept: "application/json", "Content-Type": "application/json" };
const VERSION_PAGE_SIZE = 50;
const ISSUE_PAGE_SIZE = 100;
const PROJECT_PAGE_SIZE = 50;
/** Jira answers for at most 1,000 permissions at once, and a longer list is no help to choose from. */
const MAX_PROJECTS = 500;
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
    listProjects: async (accountId) => {
      const projects = await searchProjects(api.asApp());
      try {
        const question = { accountId, permissions: ["BROWSE_PROJECTS"] };
        const { byProject } = await askForGrants(projects, question);
        return projects.filter(({ id }) => isGranted(byProject, "BROWSE_PROJECTS", id));
      } catch (error) {
        if (isRefusal(error, 401, 403)) {
          return searchProjects(api.asUser());
        }
        throw error;
      }
    },

    findProject: async (projectKey) => {
      try {
        const project = await readJson(
          api.asApp().requestJira(route`/rest/api/3/project/${projectKey}`),
          `read the project ${projectKey}`,
        );
        return toProject(asObject(project));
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

/** Jira lets its admins manage the versions of every project, whether they hold its admin role or not. */
async function askAboutAccount(project: Project, accountId: string): Promise<ProjectAccess> {
  const { byProject, global } = await askForGrants([project], {
    accountId,
    permissions: ["BROWSE_PROJECTS", "ADMINISTER_PROJECTS"],
    globalPermissions: ["ADMINISTER"],
  });
  return {
    canBrowse: isGranted(byProject, "BROWSE_PROJECTS", project.id),
    canAdminister:
      isGranted(byProject, "ADMINISTER_PROJECTS", project.id) || global.includes("ADMINISTER"),
  };
}

interface GrantQuestion {
  readonly accountId: string;
  readonly permissions: readonly string[];
  readonly globalPermissions?: readonly string[];
}

interface Grants {
  readonly byProject: readonly JsonObject[];
  readonly global: readonly unknown[];
}

async function askForGrants(
  projects: readonly Project[],
  { accountId, permissions, globalPermissions = [] }: GrantQuestion,
): Promise<Grants> {
  if (projects.length === 0) {
    return { byProject: [], global: [] };
  }
  const answer = asObject(
    await readJson(
      api.asApp().requestJira(route`/rest/api/3/permissions/check`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({
          accountId,
          globalPermissions,
          projectPermissions: [{ projects: projects.map(({ id }) => Number(id)), permissions }],
        }),
      }),
      `check who may use ${projects.length === 1 ? (projects[0]?.key ?? "") : "these projects"}`,
    ),
  );
  return {
    byProject: asList(answer.projectPermissions).map(asObject),
    global: asList(answer.globalPermissions),
  };
}

function isGranted(grants: readonly JsonObject[], permission: string, projectId: string): boolean {
  return grants.some(
    (grant) =>
      grant.permission === permission && asList(grant.projects).includes(Number(projectId)),
  );
}

async function searchProjects(identity: Identity): Promise<Project[]> {
  const found: JsonObject[] = [];
  let isLast = false;
  while (!isLast && found.length < MAX_PROJECTS) {
    const page = asObject(
      await readJson(
        identity.requestJira(
          route`/rest/api/3/project/search?orderBy=name&startAt=${String(found.length)}&maxResults=${String(PROJECT_PAGE_SIZE)}`,
        ),
        "list the projects",
      ),
    );
    const values = asList(page.values).map(asObject);
    found.push(...values);
    isLast = page.isLast !== false || values.length === 0;
  }
  const isSoftware = (project: JsonObject): boolean => project.projectTypeKey === "software";
  return [...found.filter(isSoftware), ...found.filter((project) => !isSoftware(project))].map(
    toProject,
  );
}

/** For sites that do not let the app ask about other people. */
async function askAsThePerson({ key }: Project): Promise<ProjectAccess> {
  try {
    const answer = await readJson(
      api
        .asUser()
        .requestJira(
          route`/rest/api/3/mypermissions?projectKey=${key}&permissions=${"BROWSE_PROJECTS,ADMINISTER_PROJECTS,ADMINISTER"}`,
        ),
      `check who may use ${key}`,
    );
    const isGranted = (permission: string): boolean =>
      readPath(answer, "permissions", permission).havePermission === true;
    return {
      canBrowse: isGranted("BROWSE_PROJECTS"),
      canAdminister: isGranted("ADMINISTER_PROJECTS") || isGranted("ADMINISTER"),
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

function toProject({ id, key, name }: JsonObject): Project {
  return { id: asText(id), key: asText(key), name: asText(name) };
}

function toVersion({ id, name, releaseDate }: JsonObject): Version {
  return { id: asText(id), name: asText(name), releaseDate: asText(releaseDate) || null };
}
