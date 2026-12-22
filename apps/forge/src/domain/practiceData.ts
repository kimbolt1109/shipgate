import {
  InvalidInputError,
  NotAllowedError,
  type AdfNode,
  type JiraReleasesPort,
  type PageLabel,
  type PracticeData,
  type PracticeTarget,
} from "@shipgate/core";

import {
  createPracticePages,
  PRACTICE_BLOCK,
  PRACTICE_ISSUES,
  PRACTICE_VERSIONS,
  type PracticeIssue,
} from "@/domain/practiceContent";
import { openProject, type OpenProject, type Reader } from "@/domain/projectAccess";
import { createDocument, createParagraph } from "@/lib/adfBuilder";

export interface NewIssue {
  readonly projectId: string;
  readonly issueTypeId: string;
  readonly summary: string;
  readonly description: AdfNode;
  readonly versionId: string | null;
}

/** Creates things as the person who asked, so nobody can add what they could not add by hand. */
export interface PracticeWorkspacePort {
  listSpaces(): Promise<PracticeTarget[]>;
  /** `hasReleases`: whether the create screen of this kind of issue offers "Fix versions". */
  describeProject(projectId: string): Promise<{ issueTypeId: string; hasReleases: boolean }>;
  createVersion(projectId: string, name: string): Promise<{ id: string }>;
  createIssue(issue: NewIssue): Promise<{ id: string; key: string }>;
  /** Fails unless Jira then shows the second issue as blocked by the first. */
  linkBlocker(blockerKey: string, blockedKey: string): Promise<void>;
  completeIssue(issueKey: string): Promise<void>;
  createPage(spaceId: string, title: string, body: AdfNode): Promise<{ id: string }>;
  labelPage(pageId: string, label: PageLabel): Promise<void>;
  deleteIssue(issueId: string): Promise<void>;
  deleteVersion(versionId: string): Promise<void>;
  deletePage(pageId: string): Promise<void>;
}

/** Remembers what was created, so that removing practice data can never touch real work. */
export interface PracticeRecordPort {
  load(): Promise<PracticeData | null>;
  save(data: PracticeData): Promise<void>;
  clear(): Promise<void>;
}

export interface PracticeDataService {
  get(reader: Reader): Promise<PracticeData | null>;
  listSpaces(reader: Reader): Promise<PracticeTarget[]>;
  add(reader: Reader, spaceId: string): Promise<PracticeData>;
  remove(reader: Reader): Promise<void>;
}

export interface PracticeDataDeps {
  readonly jira: JiraReleasesPort;
  readonly workspace: PracticeWorkspacePort;
  readonly records: PracticeRecordPort;
  readonly clock: { nowIso(): string };
}

const NOTICE = "Practice data of ShipGate. Remove it on the ShipGate page of this project.";

export function createPracticeDataService(deps: PracticeDataDeps): PracticeDataService {
  const { jira, workspace, records, clock } = deps;

  const assertAdministers = ({ project, access }: OpenProject): void => {
    if (!access.canAdminister) {
      throw new NotAllowedError(
        `Only people who administer ${project.key} can add or remove practice data.`,
      );
    }
  };

  /** The data may be in another project than the page. A deleted one blocks nobody. */
  const assertMayRemove = async (data: PracticeData, reader: Reader): Promise<void> => {
    const current = await openProject(jira, reader);
    const holder =
      data.projectKey === current.project.key ? null : await jira.findProject(data.projectKey);
    assertAdministers(
      holder === null
        ? current
        : { project: holder, access: await jira.getAccess(holder, reader.accountId) },
    );
  };

  return {
    get: async (reader) => {
      await openProject(jira, reader);
      return records.load();
    },

    listSpaces: async (reader) => {
      await openProject(jira, reader);
      return workspace.listSpaces();
    },

    add: async (reader, spaceId) => {
      const opened = await openProject(jira, reader);
      assertAdministers(opened);
      if ((await records.load()) !== null) {
        throw new InvalidInputError("There is practice data already. Remove it first.");
      }
      const { id: projectId, key: projectKey } = opened.project;
      const { issueTypeId, hasReleases } = await workspace.describeProject(projectId);
      if (!hasReleases) {
        throw new InvalidInputError(
          "This project has no releases switched on. Turn on Releases in its settings, or choose another project.",
        );
      }

      let data: PracticeData = {
        projectKey,
        versions: [],
        issues: [],
        pages: [],
        isComplete: false,
      };
      let saving: Promise<void> = Promise.resolve();
      // Saved after every single item, so that a half-finished add can be removed completely. One
      // save at a time, so that a slow one cannot arrive late and hide what came after it.
      const record = (add: (before: PracticeData) => Partial<PracticeData>): Promise<void> => {
        data = { ...data, ...add(data) };
        saving = saving.catch(() => undefined).then(() => records.save(data));
        return saving;
      };

      const versionIds = new Map<string, string>();
      for (const { name, lesson } of PRACTICE_VERSIONS) {
        const { id } = await workspace.createVersion(projectId, name);
        await record(({ versions }) => ({ versions: [...versions, { id, name, lesson }] }));
        versionIds.set(name, id);
      }

      // Side by side where that is safe: a screen waits no longer than 25 seconds for Forge.
      const created = await finishAll(
        PRACTICE_ISSUES.map(async (issue): Promise<PracticeIssue & { key: string }> => {
          const { title, versionName } = issue;
          const { id, key } = await workspace.createIssue({
            projectId,
            issueTypeId,
            summary: title,
            description: createDocument(
              createParagraph(issue.description),
              createParagraph(NOTICE),
            ),
            versionId: versionName === null ? null : (versionIds.get(versionName) ?? null),
          });
          await record(({ issues }) => ({ issues: [...issues, { id, key, title }] }));
          return { ...issue, key };
        }),
      );

      const linkAndComplete = async (): Promise<void> => {
        const keyOf = (title: string): string =>
          created.find((issue) => issue.title === title)?.key ?? "";
        await workspace.linkBlocker(keyOf(PRACTICE_BLOCK.blocker), keyOf(PRACTICE_BLOCK.blocked));
        await finishAll(
          created.filter((issue) => issue.isDone).map(({ key }) => workspace.completeIssue(key)),
        );
      };
      const createPages = async (): Promise<void> => {
        const today = clock.nowIso().slice(0, 10);
        for (const { title, label, body } of createPracticePages(created, today)) {
          const { id } = await workspace.createPage(spaceId, title, body);
          await record(({ pages }) => ({ pages: [...pages, { id, title, label }] }));
          await workspace.labelPage(id, label);
        }
      };
      await finishAll([linkAndComplete(), createPages()]);
      await record(() => ({ isComplete: true }));
      return data;
    },

    remove: async (reader) => {
      const data = await records.load();
      if (data === null) {
        await openProject(jira, reader);
        return;
      }
      await assertMayRemove(data, reader);
      // One at a time and the record last: after a failure, removing again finishes the job.
      for (const issue of data.issues) {
        await workspace.deleteIssue(issue.id);
      }
      for (const version of data.versions) {
        await workspace.deleteVersion(version.id);
      }
      for (const page of data.pages) {
        await workspace.deletePage(page.id);
      }
      await records.clear();
    },
  };
}

/** Waits for every one of them, also when one fails, so that all that gets created is recorded. */
async function finishAll<T>(work: readonly Promise<T>[]): Promise<T[]> {
  await Promise.allSettled(work);
  return Promise.all(work);
}
