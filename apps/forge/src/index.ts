import { createForgeResolver } from "@/api/resolvers";
import { createApp } from "@/app";
import { loadConfig } from "@/config";
import { createAtlassianAdapters } from "@/infrastructure/atlassianAdapters";
import { createLogger } from "@/lib/logger";

const app = createApp(createAtlassianAdapters(), createLogger(loadConfig().logLevel));

/** The functions Forge calls. `manifest.yml` names every one of them. */
export const resolver = createForgeResolver(app.resolvers);
export const listVersions = app.actions.listVersions;
export const checkVersion = app.actions.checkVersion;
export const draftReleaseNotes = app.actions.draftReleaseNotes;
export const askForException = app.actions.askForException;
export const reportAccounts = app.reportAccounts;
