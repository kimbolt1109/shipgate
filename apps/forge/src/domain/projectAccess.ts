import {
  NotFoundError,
  type JiraReleasesPort,
  type Project,
  type ProjectAccess,
} from "@shipgate/core";

/** Who is asking, and about which project. The account id always comes from Forge's context. */
export interface Reader {
  readonly projectKey: string;
  readonly accountId: string;
}

export interface OpenProject {
  readonly project: Project;
  readonly access: ProjectAccess;
}

/**
 * The one way into a project. A missing project and a hidden one get the same answer, so that
 * nobody learns what exists by asking.
 */
export async function openProject(
  jira: JiraReleasesPort,
  { projectKey, accountId }: Reader,
): Promise<OpenProject> {
  const hidden = (): NotFoundError =>
    new NotFoundError(`${projectKey} does not exist, or you may not see it.`);
  const project = await jira.findProject(projectKey);
  if (project === null) {
    throw hidden();
  }
  const access = await jira.getAccess(project, accountId);
  if (!access.canBrowse) {
    throw hidden();
  }
  return { project, access };
}
