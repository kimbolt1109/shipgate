import { describe, expect, it } from "vitest";

import { findIssueKeys } from "./issueKeys";

describe("findIssueKeys", () => {
  it("names each key once, in order of appearance", () => {
    expect(findIssueKeys("SHOP-9 and SHOP-2, then SHOP-9 again", "SHOP")).toEqual([
      "SHOP-9",
      "SHOP-2",
    ]);
  });

  it("leaves out the keys of other projects", () => {
    expect(findIssueKeys("PAY-1 SHOP-1 API-2", "SHOP")).toEqual(["SHOP-1"]);
  });

  it.each(["XSHOP-1", "SHOP-1a", "SHOP-1_old", "shop-1", "Shop-1", "SHOP-", "SHOP 1"])(
    "does not count %s",
    (word) => {
      expect(findIssueKeys(`see ${word} now`, "SHOP")).toEqual([]);
    },
  );

  it("does not take SHOP-12 for SHOP-1", () => {
    expect(findIssueKeys("SHOP-12", "SHOP")).toEqual(["SHOP-12"]);
  });

  it.each([
    "https://example.atlassian.net/browse/SHOP-3",
    "feature/SHOP-3-retry-payments",
    "(SHOP-3).",
    "Fixed: SHOP-3, and more",
    "`SHOP-3`",
  ])("finds the key in %s", (line) => {
    expect(findIssueKeys(line, "SHOP")).toEqual(["SHOP-3"]);
  });

  it("does not take a number such as API-2.0 for an issue", () => {
    expect(findIssueKeys("Moved to API-2.0", "API")).toEqual([]);
  });

  it("works for a project key with digits", () => {
    expect(findIssueKeys("R2D2-7 and R2-7", "R2D2")).toEqual(["R2D2-7"]);
  });
});
