import api, { privacy, route } from "@forge/api";

import type { AppPorts } from "@/domain/appPorts";
import { asObject, asText } from "@/lib/json";

import { createDecisionArchive, createDecisionStore, createPracticeRecord } from "./appStorage";
import { readJson } from "./atlassianResponse";
import { createConfluencePages } from "./confluencePages";
import { createJiraReleases } from "./jiraReleases";
import { createPracticeWorkspace } from "./practiceWorkspace";

/** Everything ShipGate needs, from the site it is installed on. */
export function createAtlassianAdapters(): AppPorts {
  return {
    jira: createJiraReleases(),
    confluence: createConfluencePages(),
    decisions: createDecisionStore(),
    decisionArchive: createDecisionArchive(),
    personalData: { reportAccounts: (accounts) => privacy.reportPersonalData(accounts) },
    practiceRecords: createPracticeRecord(),
    practiceWorkspace: createPracticeWorkspace(),
    getSiteUrl: async () => {
      const site = await readJson(
        api.asApp().requestJira(route`/rest/api/3/serverInfo`),
        "read the address of this site",
      );
      return asText(asObject(site).baseUrl);
    },
  };
}
