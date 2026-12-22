import { describe, expect, it } from "vitest";

import { SourceUnavailableError } from "./errors";
import { readVersionIssue } from "./versionIssues";

const status = (name: string, category: string) => ({ name, statusCategory: { key: category } });
const BLOCKS = { name: "Blocks", inward: "is blocked by", outward: "blocks" };

const linked = (key: string, category = "new") => ({
  key,
  fields: { summary: "not to be repeated", status: status("Open", category) },
});

const readFrom = (fields: Record<string, unknown>) =>
  readVersionIssue({ id: "10001", key: "SHOP-4", fields });

const blockersOf = (...issuelinks: unknown[]) => readFrom({ issuelinks }).blockers;

describe("readVersionIssue", () => {
  it("reads one issue of Jira's search", () => {
    const issue = readFrom({
      summary: "Faster checkout page",
      status: status("In Progress", "indeterminate"),
      labels: ["web", 7, "no-release-note"],
      issuelinks: [{ type: BLOCKS, inwardIssue: linked("SHOP-5") }],
    });

    expect(issue).toEqual({
      key: "SHOP-4",
      summary: "Faster checkout page",
      statusName: "In Progress",
      isDone: false,
      labels: ["web", "no-release-note"],
      blockers: [{ key: "SHOP-5", isDone: false }],
    });
  });

  it("counts a status of category done as done, whatever it is called", () => {
    expect(readFrom({ status: status("Fertig", "done") }).isDone).toBe(true);
  });

  it("does not count a status called Done of another category", () => {
    expect(readFrom({ status: status("Done", "indeterminate") }).isDone).toBe(false);
  });

  it("takes what it cannot read as not done", () => {
    expect(readVersionIssue({ key: "SHOP-4" })).toEqual({
      key: "SHOP-4",
      summary: "",
      statusName: "",
      isDone: false,
      labels: [],
      blockers: [],
    });
  });

  it("refuses an answer without a key", () => {
    expect(() => readVersionIssue({ fields: {} })).toThrow(SourceUnavailableError);
    expect(() => readVersionIssue(null)).toThrow(SourceUnavailableError);
  });
});

describe("blockers from issue links", () => {
  it("reads 'is blocked by' and ignores the other direction", () => {
    expect(
      blockersOf(
        { type: BLOCKS, inwardIssue: linked("SHOP-5") },
        { type: BLOCKS, outwardIssue: linked("SHOP-6") },
      ),
    ).toEqual([{ key: "SHOP-5", isDone: false }]);
  });

  it("knows a renamed link type by its inward text", () => {
    const type = { name: "Dependency", inward: "Is Blocked By", outward: "holds up" };

    expect(blockersOf({ type, inwardIssue: linked("PAY-1") })).toEqual([
      { key: "PAY-1", isDone: false },
    ]);
  });

  it("knows the type by its name in any case", () => {
    const type = { name: "blocks", inward: "wird blockiert von" };

    expect(blockersOf({ type, inwardIssue: linked("SHOP-5", "done") })).toEqual([
      { key: "SHOP-5", isDone: true },
    ]);
  });

  it("ignores a link of an unrelated type", () => {
    const type = { name: "Relates", inward: "relates to" };

    expect(blockersOf({ type, inwardIssue: linked("SHOP-5") })).toEqual([]);
  });

  it("names a blocker once, also when two links name it", () => {
    const link = { type: BLOCKS, inwardIssue: linked("SHOP-5") };

    expect(blockersOf(link, link)).toHaveLength(1);
  });
});
