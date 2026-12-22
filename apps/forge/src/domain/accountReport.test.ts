import type { StoredDecision } from "@shipgate/core";
import { describe, expect, it, vi } from "vitest";

import { createMemorySite, type MemorySiteOptions } from "@/infrastructure/memorySite";

import { createAccountReport, FORGOTTEN_ACCOUNT } from "./accountReport";

function createDecision(accountId: string, day: string, findingKey = day): StoredDecision {
  return {
    findingKey,
    reason: "Agreed with the team.",
    accountId,
    createdAtIso: `${day}T09:00:00.000Z`,
  };
}

async function setUp(decisions: readonly StoredDecision[], options: MemorySiteOptions = {}) {
  const site = createMemorySite(options);
  for (const [index, decision] of decisions.entries()) {
    const kind = index % 2 === 0 ? "request" : "exception";
    await site.ports.decisions.save(kind, String(index % 3), decision);
  }
  const { decisionArchive, personalData } = site.ports;
  return { site, run: createAccountReport(decisionArchive, personalData) };
}

describe("the weekly report of stored account ids", () => {
  it("sends one entry for each person, dated by their oldest decision", async () => {
    const { site, run } = await setUp([
      createDecision("ada", "2026-12-20"),
      createDecision("ada", "2026-12-01"),
      createDecision("bo", "2026-12-10"),
      createDecision("ada", "2026-12-15"),
    ]);

    await run();

    expect(site.sentReports).toHaveLength(1);
    expect(
      [...(site.sentReports[0] ?? [])].sort((a, b) => a.accountId.localeCompare(b.accountId)),
    ).toEqual([
      { accountId: "ada", updatedAt: "2026-12-01T09:00:00.000Z" },
      { accountId: "bo", updatedAt: "2026-12-10T09:00:00.000Z" },
    ]);
  });

  it("forgets every mention of a closed account and leaves the others", async () => {
    const { site, run } = await setUp(
      [
        createDecision("gone", "2026-12-01"),
        createDecision("here", "2026-12-02"),
        createDecision("gone", "2026-12-03"),
      ],
      { closedAccounts: ["gone"] },
    );

    await run();

    const stored = await site.ports.decisionArchive.listEveryDecision();
    expect(stored.map(({ decision }) => decision.accountId).sort()).toEqual(
      ["here", FORGOTTEN_ACCOUNT, FORGOTTEN_ACCOUNT].sort(),
    );
    expect(stored.every(({ decision }) => decision.reason === "Agreed with the team.")).toBe(true);
  });

  it("never sends a forgotten account", async () => {
    const { site, run } = await setUp([createDecision(FORGOTTEN_ACCOUNT, "2026-12-01")]);

    await run();

    expect(site.sentReports).toEqual([]);
  });

  it("sends nothing when nothing is stored", async () => {
    const { site, run } = await setUp([]);

    await run();

    expect(site.sentReports).toEqual([]);
  });

  it("changes nothing when Atlassian asks for an update, as no name is stored", async () => {
    const forgetAccount = vi.fn();
    const decision = createDecision("ada", "2026-12-01");

    await createAccountReport(
      { listEveryDecision: async () => [{ entryId: "1", decision }], forgetAccount },
      { reportAccounts: async () => [{ accountId: "ada", status: "updated" }] },
    )();

    expect(forgetAccount).not.toHaveBeenCalled();
  });

  it("passes a failing report on to the job that logs it", async () => {
    const failure = new Error("503");

    await expect(
      createAccountReport(
        {
          listEveryDecision: async () => [
            { entryId: "1", decision: createDecision("ada", "2026-12-01") },
          ],
          forgetAccount: vi.fn(),
        },
        { reportAccounts: () => Promise.reject(failure) },
      )(),
    ).rejects.toBe(failure);
  });
});
