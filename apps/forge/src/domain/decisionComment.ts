import type { AdfNode, Finding, Version } from "@shipgate/core";

import { createDocument, createParagraph } from "@/lib/adfBuilder";

/** Jira shows who wrote a comment, so the text does not name the person again. */
export function describeAcceptance(version: Version, finding: Finding, reason: string): AdfNode {
  return createDocument(
    createParagraph(`ShipGate: an exception was accepted for version ${version.name}.`),
    createParagraph(finding.message),
    createParagraph(`Reason: ${reason}`),
  );
}

export function describeWithdrawal(version: Version, finding: Finding): AdfNode {
  return createDocument(
    createParagraph(`ShipGate: an exception for version ${version.name} was undone.`),
    createParagraph(`This is open again: ${finding.message}`),
  );
}
