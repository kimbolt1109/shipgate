import { InvalidInputError, type Reply, type ResolverAnswers } from "@shipgate/core";
import Resolver from "@forge/resolver";

import {
  readFindingId,
  readOptionalText,
  readProjectKey,
  readSpaceId,
  readText,
  readVersionId,
} from "@/api/payload";
import { toReply } from "@/api/reply";
import type { PracticeDataService } from "@/domain/practiceData";
import type { Reader } from "@/domain/projectAccess";
import type { FindingChoice, ReasonedChoice, ReleaseService } from "@/domain/releaseService";
import { asObject, readPath, type JsonObject } from "@/lib/json";
import type { Logger } from "@/lib/logger";

/** `payload` comes from the browser. `context` comes from Atlassian and can be trusted. */
export interface ResolverRequest {
  readonly payload?: unknown;
  readonly context?: unknown;
}

export type ResolverHandlers = {
  readonly [Name in keyof ResolverAnswers]: (
    request: ResolverRequest,
  ) => Promise<Reply<ResolverAnswers[Name]>>;
};

/** What the app's own screen can ask for. */
export function createResolverHandlers(
  releases: ReleaseService,
  practiceData: PracticeDataService,
  logger: Logger,
): ResolverHandlers {
  const answer =
    <T>(name: string, run: (reader: Reader, payload: JsonObject) => Promise<T>) =>
    (request: ResolverRequest): Promise<Reply<T>> =>
      toReply(logger, name, () =>
        run(
          readReader(asObject(request.context), asObject(request.payload)),
          asObject(request.payload),
        ),
      );

  return {
    listProjects: (request) =>
      toReply(logger, "listProjects", () =>
        releases.listProjects(readAccountId(asObject(request.context))),
      ),
    listVersions: answer("listVersions", (reader) => releases.listVersions(reader)),
    checkVersion: answer("checkVersion", (reader, payload) =>
      releases.checkVersion(reader, { versionId: readVersionId(payload) }),
    ),
    askForException: answer("askForException", (reader, payload) =>
      releases.askForException(reader, readReasonedChoice(payload)),
    ),
    acceptException: answer("acceptException", (reader, payload) =>
      releases.acceptException(reader, readReasonedChoice(payload)),
    ),
    declineRequest: answer("declineRequest", (reader, payload) =>
      releases.declineRequest(reader, readChoice(payload)),
    ),
    undoException: answer("undoException", (reader, payload) =>
      releases.undoException(reader, readChoice(payload)),
    ),
    getPracticeData: answer("getPracticeData", (reader) => practiceData.get(reader)),
    listPracticeSpaces: answer("listPracticeSpaces", (reader) => practiceData.listSpaces(reader)),
    addPracticeData: answer("addPracticeData", (reader, payload) =>
      practiceData.add(reader, readSpaceId(payload)),
    ),
    removePracticeData: answer("removePracticeData", async (reader) => {
      await practiceData.remove(reader);
      return null;
    }),
  };
}

export function createForgeResolver(
  handlers: ResolverHandlers,
): ReturnType<Resolver["getDefinitions"]> {
  const resolver = new Resolver();
  for (const [name, handle] of Object.entries(handlers)) {
    resolver.define(name, handle);
  }
  return resolver.getDefinitions();
}

/**
 * The person always comes from Jira's side. So does the project, on the page inside a project. The
 * page under Apps belongs to no project, so there the browser names one, and `openProject` lets
 * only people in who may browse it.
 */
function readReader(context: JsonObject, payload: JsonObject): Reader {
  const accountId = readAccountId(context);
  const openedIn = readPath(context, "extension", "project");
  const isInProject = readOptionalText(openedIn, "key") !== undefined;
  return {
    accountId,
    projectKey: isInProject
      ? readProjectKey(openedIn, "key")
      : readProjectKey(payload, "projectKey"),
  };
}

function readAccountId(context: JsonObject): string {
  const accountId = readOptionalText(context, "accountId");
  if (accountId === undefined) {
    throw new InvalidInputError("ShipGate needs to know who is asking. Sign in and try again.");
  }
  return accountId;
}

function readChoice(payload: JsonObject): FindingChoice {
  return { version: { versionId: readVersionId(payload) }, findingId: readFindingId(payload) };
}

function readReasonedChoice(payload: JsonObject): ReasonedChoice {
  return { ...readChoice(payload), reason: readText(payload, "reason", "a reason") };
}
