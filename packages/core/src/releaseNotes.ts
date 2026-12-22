import { readAdfContent } from "./adf";
import { findIssueKeys } from "./issueKeys";
import type { PageReference, SitePage } from "./releaseReport";
import { namesVersion } from "./versionNames";

export interface ReleaseNotes {
  /** The notes pages of the version, in the order they came in: oldest first. */
  readonly pages: readonly PageReference[];
  /** Every mentioned key, with the first page that has it. */
  readonly mentions: ReadonlyMap<string, PageReference>;
}

/** A key counts as mentioned when any page whose title names the version has it. */
export function findReleaseNotes(
  sitePages: readonly SitePage[],
  versionName: string,
  projectKey: string,
): ReleaseNotes {
  const pages: PageReference[] = [];
  const mentions = new Map<string, PageReference>();
  for (const { pageId, title, body } of sitePages) {
    if (!namesVersion(title, versionName)) {
      continue;
    }
    const page = { pageId, title };
    pages.push(page);
    const { text, codeBlocks, links } = readAdfContent(body);
    for (const key of findIssueKeys([text, ...codeBlocks, ...links].join("\n"), projectKey)) {
      mentions.set(key, mentions.get(key) ?? page);
    }
  }
  return { pages, mentions };
}
