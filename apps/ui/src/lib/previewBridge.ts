import type { Reply, ResolverAnswers } from "@shipgate/core";

import { readReply, type Bridge } from "./bridge";

/** Paths that only a real site has. The site in memory has no pages of its own. */
const SITE_PATHS = /^\/(browse|wiki)(\/|$)/u;

/**
 * Stands in for Jira during development, and talks to the local server of apps/forge.
 * The address picks the project, such as `/?project=SHOP`. With `/?module=home` there is none, as on
 * the page under Apps.
 */
export function createPreviewBridge(
  location: Pick<Location, "search" | "origin" | "assign"> = window.location,
): Bridge {
  const address = new URLSearchParams(location.search);
  const moduleKey = address.get("module") ?? "releases";
  const context = {
    accountId: "preview",
    extension: moduleKey === "home" ? {} : { project: { key: address.get("project") ?? "SHOP" } },
  };
  return {
    moduleKey,
    siteUrl: location.origin,
    ask: async <Name extends keyof ResolverAnswers>(
      name: Name,
      payload: Readonly<Record<string, string>> = {},
    ) => {
      const response = await fetch(`/api/resolvers/${name}`, {
        method: "POST",
        body: JSON.stringify({ payload, context }),
      });
      return readReply((await response.json()) as Reply<ResolverAnswers[Name]>);
    },
    open: (target) => {
      // Stays on the preview, where leaving for a Jira or Confluence path would show nothing.
      if (!SITE_PATHS.test(target)) {
        location.assign(target);
      }
    },
    hasAgent: () => Promise.resolve(false),
    askAgent: () => Promise.reject(new Error("Rovo is not part of the preview.")),
  };
}
