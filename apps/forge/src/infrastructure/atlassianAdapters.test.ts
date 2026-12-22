import { beforeEach, describe, expect, it, vi } from "vitest";

import { createAtlassianAdapters } from "./atlassianAdapters";
import { answerWith, atlassian, json } from "./stubbedAtlassian";

const report = vi.hoisted(() => vi.fn());

vi.mock("@forge/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@forge/api")>()),
  default: (await import("./stubbedAtlassian")).createStubbedApi(),
  privacy: { reportPersonalData: report },
}));

const ports = createAtlassianAdapters();

beforeEach(() => {
  atlassian.requests.length = 0;
  report.mockReset();
});

describe("the site itself", () => {
  it("gives its address, so that answers can link to it", async () => {
    answerWith({ "/rest/api/3/serverInfo": json({ baseUrl: "https://shop.invalid" }) });

    expect(await ports.getSiteUrl()).toBe("https://shop.invalid");
    expect(atlassian.requests.map(({ identity }) => identity)).toEqual(["app"]);
  });

  it("sends the account report through Forge's own call and returns its answers", async () => {
    const accounts = [{ accountId: "a", updatedAt: "2026-12-22T09:00:00.000Z" }];
    report.mockResolvedValue([{ accountId: "a", status: "closed" }]);

    expect(await ports.personalData.reportAccounts(accounts)).toEqual([
      { accountId: "a", status: "closed" },
    ]);
    expect(report).toHaveBeenCalledWith(accounts);
  });
});
