import { describe, expect, it } from "vitest";

import {
  readFindingId,
  readOptionalText,
  readProjectKey,
  readProjectOfIssue,
  readSpaceId,
  readText,
  readVersionId,
} from "./payload";

describe("reading what was sent", () => {
  it("trims text and treats blank and non-text as not sent", () => {
    expect(readOptionalText({ a: "  x " }, "a")).toBe("x");
    expect(readOptionalText({ a: "  " }, "a")).toBeUndefined();
    expect(readOptionalText({ a: 7 }, "a")).toBeUndefined();
    expect(() => readText({}, "reason", "a reason")).toThrow("Send a reason.");
  });

  it("reads a project key in any case and refuses anything else", () => {
    expect(readProjectKey({ key: "shop" }, "key")).toBe("SHOP");
    expect(() => readProjectKey({ key: "SHOP/../x" }, "key")).toThrow("Say which project.");
    expect(() => readProjectKey({}, "key")).toThrow("Say which project.");
  });

  it("finds the project of an issue key", () => {
    expect(readProjectOfIssue({ issueKey: "shop-12" }, "issueKey")).toBe("SHOP");
    expect(readProjectOfIssue({ issueKey: "SHOP" }, "issueKey")).toBeUndefined();
  });

  it("lets only digits through as an id, because ids go into queries", () => {
    expect(readVersionId({ versionId: "10001" })).toBe("10001");
    expect(readSpaceId({ spaceId: "5" })).toBe("5");
    expect(() => readVersionId({ versionId: "1 OR project = X" })).toThrow("Choose a version.");
    expect(() => readSpaceId({})).toThrow("Choose a Confluence space.");
  });

  it("reads the id of a finding", () => {
    expect(readFindingId({ findingId: "r-1a2b3c4" })).toBe("R-1A2B3C4");
    expect(() => readFindingId({ findingId: "F-1" })).toThrow("such as R-1A2B3C4");
  });
});
