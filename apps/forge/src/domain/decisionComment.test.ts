import { readAdfContent, type Finding } from "@shipgate/core";
import { describe, expect, it } from "vitest";

import { describeAcceptance, describeWithdrawal } from "./decisionComment";

const VERSION = { id: "1", name: "1.4.0", releaseDate: null };
const FINDING: Finding = {
  id: "R-0000001",
  key: "1|OPEN_BLOCKER|SHOP-4<SHOP-5",
  rule: "OPEN_BLOCKER",
  severity: "BLOCK",
  issueKey: "SHOP-4",
  blockerKey: "SHOP-5",
  page: null,
  message: "SHOP-4 is blocked by SHOP-5, which is not done.",
  fix: "Finish SHOP-5 first.",
  canBeAccepted: true,
  request: null,
  exception: null,
};

describe("comments about decisions", () => {
  it("says what was accepted, for which version and why", () => {
    const { text } = readAdfContent(describeAcceptance(VERSION, FINDING, "The certificate waits."));

    expect(text).toBe(
      [
        "ShipGate: an exception was accepted for version 1.4.0.",
        FINDING.message,
        "Reason: The certificate waits.",
      ].join("\n"),
    );
  });

  it("says what is open again after an undo", () => {
    const { text } = readAdfContent(describeWithdrawal(VERSION, FINDING));

    expect(text).toBe(
      `ShipGate: an exception for version 1.4.0 was undone.\nThis is open again: ${FINDING.message}`,
    );
  });
});
