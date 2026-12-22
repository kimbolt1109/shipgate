import {
  InvalidInputError,
  isSameVersionName,
  joinWords,
  NotFoundError,
  type JiraReleasesPort,
  type Project,
  type Version,
} from "@shipgate/core";

/** The page names a version by its id, an agent by its name, which it may also leave out. */
export type VersionSelector =
  { readonly versionId: string } | { readonly versionName: string | undefined };

const MAX_NAMED_VERSIONS = 10;

export async function findChosenVersion(
  jira: JiraReleasesPort,
  project: Project,
  selector: VersionSelector,
): Promise<Version> {
  if ("versionId" in selector) {
    const version = await jira.findVersion(project, selector.versionId);
    if (version === null) {
      throw new NotFoundError(
        `That version of ${project.key} does not exist any more. Reload the page and choose another one.`,
      );
    }
    return version;
  }
  const { versionName } = selector;
  const versions = await jira.listUnreleasedVersions(project.key);
  if (versions.length === 0) {
    throw new NotFoundError(
      `${project.key} has no unreleased version. Create one under Releases in Jira.`,
    );
  }
  const [noun, verb] = versions.length === 1 ? ["version", "is"] : ["versions", "are"];
  const names = listNames(versions);
  if (versionName === undefined) {
    throw new InvalidInputError(
      `Say which version. The unreleased ${noun} of ${project.key} ${verb} ${names}.`,
    );
  }
  const alike = versions.filter(({ name }) => isSameVersionName(name, versionName));
  // Two versions can differ only in a "v" or a capital. Then only the exact name will do.
  const version =
    alike.length === 1 ? alike[0] : alike.find(({ name }) => name === versionName.trim());
  if (version === undefined) {
    throw new NotFoundError(
      `${project.key} has no unreleased version called "${versionName}". Its unreleased ${noun} ${verb} ${names}.`,
    );
  }
  return version;
}

function listNames(versions: readonly Version[]): string {
  const names = versions.map(({ name }) => name);
  const listed = names.slice(0, MAX_NAMED_VERSIONS);
  const rest = names.length - listed.length;
  return joinWords(rest === 0 ? listed : [...listed, `${String(rest)} more`]);
}
