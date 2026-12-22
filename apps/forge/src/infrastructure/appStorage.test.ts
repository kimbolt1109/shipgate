import type { StoredDecision } from "@shipgate/core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createDecisionArchive, createDecisionStore, createPracticeRecord } from "./appStorage";

const storage = vi.hoisted(() => new Map<string, unknown>());

/** Behaves like Forge storage, but gives only two entries at a time. */
vi.mock("@forge/kvs", async (importOriginal) => {
  const createQuery = (prefix = "", start = 0): unknown => ({
    where: (_key: "key", condition: { values: string[] }) => createQuery(condition.values[0]),
    limit: () => createQuery(prefix, start),
    cursor: (cursor: string) => createQuery(prefix, Number(cursor)),
    getMany: async () => {
      const found = [...storage].filter(([key]) => key.startsWith(prefix));
      const results = found.slice(start, start + 2).map(([key, value]) => ({ key, value }));
      return start + 2 < found.length ? { results, nextCursor: String(start + 2) } : { results };
    },
  });
  return {
    ...(await importOriginal<typeof import("@forge/kvs")>()),
    kvs: {
      get: async (key: string) => storage.get(key),
      set: async (key: string, value: unknown) => void storage.set(key, value),
      delete: async (key: string) => void storage.delete(key),
      query: () => createQuery(),
    },
  };
});

beforeEach(() => storage.clear());

function createDecision(findingKey: string, accountId = "me"): StoredDecision {
  return {
    findingKey,
    reason: "Agreed with the team",
    accountId,
    createdAtIso: "2026-12-22T09:00:00.000Z",
  };
}

describe("decisions in Forge storage", () => {
  const store = createDecisionStore();

  it("keeps kinds and versions apart and reads every storage page", async () => {
    const keys = ["12|OPEN_BLOCKER|SHOP-4<SHOP-5", "b", "c", "d", "e"];
    for (const key of keys) {
      await store.save("request", "12", createDecision(key));
    }
    await store.save("request", "123", createDecision("other version"));
    await store.save("exception", "12", createDecision("b"));

    const requests = await store.list("request", "12");
    expect(requests.map(({ findingKey }) => findingKey)).toEqual(keys);
    expect(await store.list("exception", "12")).toHaveLength(1);
    expect([...storage.keys()].every((key) => /^[\w:.\-#]+$/u.test(key))).toBe(true);

    await store.remove("request", "12", "c");
    expect(await store.list("request", "12")).toHaveLength(4);
  });

  it("keeps one entry for each finding", async () => {
    await store.save("request", "12", createDecision("a", "first"));
    await store.save("request", "12", createDecision("a", "second"));

    expect(await store.list("request", "12")).toMatchObject([{ accountId: "second" }]);
  });
});

describe("the archive of decisions", () => {
  const store = createDecisionStore();
  const archive = createDecisionArchive();

  it("lists both kinds of every version, past one storage page, and nothing else", async () => {
    for (const key of ["a", "b", "c"]) {
      await store.save("request", "1", createDecision(key));
      await store.save("exception", "2", createDecision(key));
    }
    await createPracticeRecord().save({
      projectKey: "SHOP",
      versions: [],
      issues: [],
      pages: [],
      isComplete: true,
    });

    expect(await archive.listEveryDecision()).toHaveLength(6);
  });

  it("forgets the account of one entry and keeps the rest of it", async () => {
    await store.save("request", "1", createDecision("a", "closed-account"));
    const [entry] = await archive.listEveryDecision();

    await archive.forgetAccount(entry?.entryId ?? "", "closed-account");

    expect(await store.list("request", "1")).toEqual([createDecision("a", "unknown")]);
  });

  it("leaves an entry that was removed or decided anew since it was listed", async () => {
    await store.save("request", "1", createDecision("a", "new-person"));
    const [entry] = await archive.listEveryDecision();

    await archive.forgetAccount(entry?.entryId ?? "", "old-person");
    await archive.forgetAccount("request:1:gone", "old-person");

    expect(await store.list("request", "1")).toEqual([createDecision("a", "new-person")]);
    expect(storage.size).toBe(1);
  });
});

describe("the record of the practice data", () => {
  it("is kept until it is cleared", async () => {
    const records = createPracticeRecord();
    const data = { projectKey: "SHOP", versions: [], issues: [], pages: [], isComplete: false };

    expect(await records.load()).toBeNull();
    await records.save(data);
    expect(await records.load()).toEqual(data);
    await records.clear();
    expect(await records.load()).toBeNull();
  });
});
