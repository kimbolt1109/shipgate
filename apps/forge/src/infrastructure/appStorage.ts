import { createHash } from "node:crypto";

import type { DecisionKind, DecisionStorePort, PracticeData, StoredDecision } from "@shipgate/core";
import { kvs, WhereConditions } from "@forge/kvs";

import {
  FORGOTTEN_ACCOUNT,
  type ArchivedDecision,
  type DecisionArchivePort,
} from "@/domain/accountReport";
import type { PracticeRecordPort } from "@/domain/practiceData";

const PRACTICE_DATA_KEY = "practice-data";
const DECISION_KINDS: readonly DecisionKind[] = ["request", "exception"];
const PAGE_SIZE = 100;

/** One entry per finding, so that two people deciding at the same moment cannot undo each other. */
export function createDecisionStore(): DecisionStorePort {
  return {
    list: async (kind, versionId) => {
      const entries = await listEntries(`${kind}:${versionId}:`);
      return entries.map(({ decision }) => decision);
    },
    save: (kind, versionId, decision) =>
      kvs.set(createKey(kind, versionId, decision.findingKey), decision),
    remove: (kind, versionId, findingKey) => kvs.delete(createKey(kind, versionId, findingKey)),
  };
}

export function createDecisionArchive(): DecisionArchivePort {
  return {
    listEveryDecision: async () => {
      const entries: ArchivedDecision[] = [];
      for (const kind of DECISION_KINDS) {
        entries.push(...(await listEntries(`${kind}:`)));
      }
      return entries;
    },
    forgetAccount: async (entryId, accountId) => {
      // Read again, so that a decision undone in the meantime does not come back.
      const decision = await kvs.get<StoredDecision>(entryId);
      if (decision?.accountId === accountId) {
        await kvs.set(entryId, { ...decision, accountId: FORGOTTEN_ACCOUNT });
      }
    },
  };
}

export function createPracticeRecord(): PracticeRecordPort {
  return {
    load: async () => (await kvs.get<PracticeData>(PRACTICE_DATA_KEY)) ?? null,
    save: (data) => kvs.set(PRACTICE_DATA_KEY, data),
    clear: () => kvs.delete(PRACTICE_DATA_KEY),
  };
}

async function listEntries(prefix: string): Promise<ArchivedDecision[]> {
  const entries: ArchivedDecision[] = [];
  let cursor: string | undefined;
  do {
    const query = kvs.query().where("key", WhereConditions.beginsWith(prefix)).limit(PAGE_SIZE);
    const page = await (
      cursor === undefined ? query : query.cursor(cursor)
    ).getMany<StoredDecision>();
    entries.push(...page.results.map(({ key, value }) => ({ entryId: key, decision: value })));
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  return entries;
}

/** Finding keys hold characters that storage keys may not contain. */
function createKey(kind: DecisionKind, versionId: string, findingKey: string): string {
  const digest = createHash("sha256").update(findingKey).digest("hex").slice(0, 32);
  return `${kind}:${versionId}:${digest}`;
}
