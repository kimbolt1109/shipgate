import { InvalidInputError } from "@shipgate/core";

import {
  readFindingId,
  readOptionalText,
  readProjectKey,
  readProjectOfIssue,
  readText,
} from "@/api/payload";
import { toReply } from "@/api/reply";
import {
  describeCheckForAgent,
  describeDraftForAgent,
  describeRequestForAgent,
  describeVersionsForAgent,
  type AgentCheck,
  type AgentDraft,
  type AgentRequestAnswer,
  type AgentVersionList,
} from "@/domain/agentAnswer";
import type { Reader } from "@/domain/projectAccess";
import { NOT_CONNECTED, type AgentReleaseService } from "@/domain/releaseService";
import { asObject, readPath, type JsonObject } from "@/lib/json";
import type { Logger } from "@/lib/logger";

export interface ActionFailure {
  readonly error: string;
}

type ActionHandler<T> = (payload: unknown, context?: unknown) => Promise<T | ActionFailure>;

/** What Rovo and other agents can call. None of these decides anything. */
export interface ActionHandlers {
  readonly listVersions: ActionHandler<AgentVersionList>;
  readonly checkVersion: ActionHandler<AgentCheck>;
  readonly draftReleaseNotes: ActionHandler<AgentDraft>;
  readonly askForException: ActionHandler<AgentRequestAnswer>;
}

/**
 * The inputs are written by a language model, so they never decide who is asking. The
 * account comes from the second argument, which Atlassian fills in.
 */
export function createActionHandlers(
  releases: AgentReleaseService,
  getSiteUrl: () => Promise<string>,
  logger: Logger,
): ActionHandlers {
  const handle =
    <T>(name: string, run: (reader: Reader, inputs: JsonObject) => Promise<T>): ActionHandler<T> =>
    async (payload, context) => {
      const inputs = asObject(payload);
      const reply = await toReply(logger, name, () =>
        run(
          { accountId: readAccountId(asObject(context)), projectKey: readChosenProject(inputs) },
          inputs,
        ),
      );
      return reply.ok ? reply.data : { error: reply.error.message };
    };

  const check = (reader: Reader, inputs: JsonObject) =>
    Promise.all([
      releases.checkVersion(reader, { versionName: readOptionalText(inputs, "versionName") }),
      getSiteUrl(),
    ]);

  return {
    listVersions: handle("list-versions", async (reader) =>
      describeVersionsForAgent(await releases.listVersions(reader), NOT_CONNECTED),
    ),

    checkVersion: handle("check-version", async (reader, inputs) =>
      describeCheckForAgent(...(await check(reader, inputs))),
    ),

    draftReleaseNotes: handle("draft-release-notes", async (reader, inputs) =>
      describeDraftForAgent(...(await check(reader, inputs))),
    ),

    askForException: handle("ask-for-exception", async (reader, inputs) => {
      const findingId = readFindingId(inputs);
      const answer = await releases.askForException(reader, {
        version: { versionName: readOptionalText(inputs, "versionName") },
        findingId,
        reason: readText(inputs, "reason", "the reason, in the words of the person asking"),
      });
      return describeRequestForAgent(answer, findingId);
    }),
  };
}

/** The project the agent named, or else the one that is open next to the chat. */
function readChosenProject(inputs: JsonObject): string {
  const open = readPath(inputs, "context", "jira");
  const projectKey =
    readOptionalText(inputs, "projectKey") ??
    readOptionalText(open, "projectKey") ??
    readProjectOfIssue(open, "issueKey");
  return readProjectKey({ projectKey }, "projectKey");
}

function readAccountId(context: JsonObject): string {
  const accountId = readOptionalText(readPath(context, "principal"), "accountId");
  if (accountId === undefined) {
    throw new InvalidInputError("ShipGate needs to know who is asking. Sign in and try again.");
  }
  return accountId;
}
