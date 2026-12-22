import {
  readVersionIssue,
  SourceUnavailableError,
  type PageLabel,
  type PracticeData,
  type Project,
  type SitePage,
  type StoredDecision,
  type Version,
} from "@shipgate/core";

import { FORGOTTEN_ACCOUNT, type ReportedAccount } from "@/domain/accountReport";
import type { AppPorts } from "@/domain/appPorts";

/**
 * A Jira and a Confluence in memory, for tests and for working without an account. Only
 * `local.ts` and tests import it: the deployed app must never answer from invented data.
 */

export interface MemorySiteOptions {
  /** Accounts that may not browse any project. */
  readonly strangers?: readonly string[];
  /** The accounts that administer the projects. Everyone else who may browse when left out. */
  readonly admins?: readonly string[];
  readonly isConfluenceConnected?: boolean;
  readonly hasReleases?: boolean;
  /** Accounts that the personal data report answers with "closed". */
  readonly closedAccounts?: readonly string[];
}

export interface MemoryPerson {
  readonly accountId: string;
  readonly displayName: string;
}

export interface MemoryIssue {
  readonly summary: string;
  readonly projectKey?: string;
  readonly versionId?: string;
  readonly isDone?: boolean;
  readonly statusName?: string;
  readonly labels?: readonly string[];
  readonly reporter?: MemoryPerson;
}

interface StoredIssue extends MemoryIssue {
  readonly id: string;
  readonly key: string;
  isDone: boolean;
  blockedBy: string[];
}

interface StoredVersion extends Version {
  readonly projectKey: string;
}

export interface MemorySite {
  readonly ports: AppPorts;
  addVersion(name: string, details?: { projectKey?: string; releaseDate?: string }): string;
  /** Gives the key of the new issue. */
  addIssue(issue: MemoryIssue): string;
  blockIssue(blockedKey: string, blockerKey: string): void;
  addPage(title: string, body: unknown, label: PageLabel): string;
  readComments(issueKey: string): readonly unknown[];
  /** What was sent to the personal data report, one entry per call. */
  readonly sentReports: readonly (readonly ReportedAccount[])[];
}

const PROJECTS: readonly Project[] = [
  { id: "10000", key: "SHOP", name: "Online shop" },
  { id: "10001", key: "OPS", name: "Operations" },
];
const SITE_URL = "https://shop.invalid";

export function createMemorySite(options: MemorySiteOptions = {}): MemorySite {
  const {
    strangers = [],
    admins,
    isConfluenceConnected = true,
    hasReleases = true,
    closedAccounts = [],
  } = options;
  const versions = new Map<string, StoredVersion>();
  const issues = new Map<string, StoredIssue>();
  const pages = new Map<string, SitePage & { label: PageLabel | null }>();
  const comments = new Map<string, unknown[]>();
  const decisions = new Map<string, StoredDecision>();
  const sentReports: (readonly ReportedAccount[])[] = [];
  let practiceData: PracticeData | null = null;
  let lastNumber = 0;

  const createId = (): string => String((lastNumber += 1) + 20_000);

  const findIssue = (issueKey: string): StoredIssue => {
    const issue = issues.get(issueKey);
    if (issue === undefined) {
      throw new SourceUnavailableError(`Could not find ${issueKey}. Check the key.`, 404);
    }
    return issue;
  };

  const addVersion: MemorySite["addVersion"] = (name, details = {}) => {
    const { projectKey = "SHOP", releaseDate = null } = details;
    const id = createId();
    versions.set(id, { id, name, releaseDate, projectKey });
    return id;
  };

  const addIssue: MemorySite["addIssue"] = (issue) => {
    const projectKey = issue.projectKey ?? "SHOP";
    const taken = [...issues.keys()].filter((key) => key.startsWith(`${projectKey}-`));
    const key = `${projectKey}-${String(taken.length + 1)}`;
    issues.set(key, {
      ...issue,
      id: createId(),
      key,
      isDone: issue.isDone ?? false,
      blockedBy: [],
    });
    return key;
  };

  const blockIssue: MemorySite["blockIssue"] = (blockedKey, blockerKey) => {
    findIssue(blockedKey).blockedBy.push(findIssue(blockerKey).key);
  };

  /** The JSON Jira's search gives, so that the same code reads it here and on a real site. */
  const describeIssue = (issue: StoredIssue): object => {
    const describeStatus = ({ isDone, statusName }: StoredIssue): object => ({
      name: statusName ?? (isDone ? "Done" : "In Progress"),
      statusCategory: { key: isDone ? "done" : "indeterminate" },
    });
    return {
      id: issue.id,
      key: issue.key,
      fields: {
        summary: issue.summary,
        status: describeStatus(issue),
        labels: issue.labels ?? [],
        issuelinks: issue.blockedBy.flatMap((blockerKey) => {
          const blocker = issues.get(blockerKey);
          return blocker === undefined
            ? []
            : [
                {
                  type: { name: "Blocks", inward: "is blocked by" },
                  inwardIssue: { key: blockerKey, fields: { status: describeStatus(blocker) } },
                },
              ];
        }),
      },
    };
  };

  const toVersion = ({ id, name, releaseDate }: StoredVersion): Version => ({
    id,
    name,
    releaseDate,
  });

  const listStored = (prefix: string): [string, StoredDecision][] =>
    [...decisions].filter(([key]) => key.startsWith(prefix));

  const ports: AppPorts = {
    jira: {
      listProjects: async (accountId) => (strangers.includes(accountId) ? [] : [...PROJECTS]),

      findProject: async (projectKey) => PROJECTS.find(({ key }) => key === projectKey) ?? null,

      getAccess: async (_project, accountId) => {
        const canBrowse = !strangers.includes(accountId);
        return {
          canBrowse,
          canAdminister: canBrowse && (admins === undefined || admins.includes(accountId)),
        };
      },

      listUnreleasedVersions: async (projectKey) =>
        [...versions.values()]
          .filter((version) => version.projectKey === projectKey)
          .reverse()
          .map(toVersion),

      findVersion: async (project, versionId) => {
        const version = versions.get(versionId);
        return version?.projectKey === project.key ? toVersion(version) : null;
      },

      listIssues: async (versionId) => {
        const found = [...issues.values()].filter((issue) => issue.versionId === versionId);
        const people = found.flatMap(({ reporter }) =>
          reporter === undefined ? [] : [[reporter.accountId, reporter.displayName] as const],
        );
        return {
          issues: found.map((issue) => readVersionIssue(describeIssue(issue))),
          hasMore: false,
          people: new Map(people),
        };
      },

      addComment: async (issueKey, body) => {
        const { key } = findIssue(issueKey);
        comments.set(key, [...(comments.get(key) ?? []), body]);
      },
    },

    confluence: {
      listPages: async (label, knownPageIds) =>
        isConfluenceConnected
          ? [...pages.values()]
              .filter((page) => page.label === label || knownPageIds.includes(page.pageId))
              .map(({ pageId, title, body }) => ({ pageId, title, body }))
          : null,
    },

    decisions: {
      list: async (kind, versionId) =>
        listStored(`${kind}:${versionId}:`).map(([, decision]) => decision),
      save: async (kind, versionId, decision) =>
        void decisions.set(`${kind}:${versionId}:${decision.findingKey}`, decision),
      remove: async (kind, versionId, findingKey) =>
        void decisions.delete(`${kind}:${versionId}:${findingKey}`),
    },

    decisionArchive: {
      listEveryDecision: async () =>
        listStored("").map(([entryId, decision]) => ({ entryId, decision })),
      forgetAccount: async (entryId, accountId) => {
        const decision = decisions.get(entryId);
        if (decision?.accountId === accountId) {
          decisions.set(entryId, { ...decision, accountId: FORGOTTEN_ACCOUNT });
        }
      },
    },

    personalData: {
      reportAccounts: async (accounts) => {
        sentReports.push(accounts);
        return accounts
          .filter(({ accountId }) => closedAccounts.includes(accountId))
          .map(({ accountId }) => ({ accountId, status: "closed" as const }));
      },
    },

    practiceRecords: {
      load: async () => practiceData,
      save: async (data) => void (practiceData = data),
      clear: async () => void (practiceData = null),
    },

    practiceWorkspace: {
      listSpaces: async () => [{ id: "1", key: "TEAM", name: "Team space" }],
      describeProject: async () => ({ issueTypeId: "1", hasReleases }),
      createVersion: async (projectId, name) => ({
        id: addVersion(name, {
          projectKey: PROJECTS.find(({ id }) => id === projectId)?.key ?? "SHOP",
        }),
      }),
      createIssue: async ({ projectId, summary, versionId }) => {
        const projectKey = PROJECTS.find(({ id }) => id === projectId)?.key ?? "SHOP";
        const key = addIssue({
          summary,
          projectKey,
          ...(versionId === null ? {} : { versionId }),
        });
        return { id: findIssue(key).id, key };
      },
      linkBlocker: async (blockerKey, blockedKey) => blockIssue(blockedKey, blockerKey),
      completeIssue: async (issueKey) => void (findIssue(issueKey).isDone = true),
      createPage: async (_spaceId, title, body) => {
        const pageId = createId();
        pages.set(pageId, { pageId, title, body, label: null });
        return { id: pageId };
      },
      labelPage: async (pageId, label) => {
        const page = pages.get(pageId);
        if (page !== undefined) {
          pages.set(pageId, { ...page, label });
        }
      },
      deleteIssue: async (issueId) => {
        for (const issue of issues.values()) {
          if (issue.id === issueId) {
            issues.delete(issue.key);
          }
        }
      },
      deleteVersion: async (versionId) => void versions.delete(versionId),
      deletePage: async (pageId) => void pages.delete(pageId),
    },

    getSiteUrl: async () => SITE_URL,
  };

  return {
    ports,
    addVersion,
    addIssue,
    blockIssue,
    addPage: (title, body, label) => {
      const pageId = createId();
      pages.set(pageId, { pageId, title, body, label });
      return pageId;
    },
    readComments: (issueKey) => comments.get(issueKey) ?? [],
    sentReports,
  };
}
