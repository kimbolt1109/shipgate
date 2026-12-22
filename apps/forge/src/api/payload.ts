import { InvalidInputError } from "@shipgate/core";

import { asText, type JsonObject } from "@/lib/json";

const PROJECT_KEY = /^[A-Z][A-Z0-9_]{0,30}$/u;
const ISSUE_KEY = /^([A-Z][A-Z0-9_]{0,30})-\d{1,9}$/u;
/** Ids go into query strings and JQL, so nothing but digits gets through. */
const NUMERIC_ID = /^\d{1,18}$/u;
const FINDING_ID = /^R-[0-9A-F]{7}$/u;

export function readOptionalText(payload: JsonObject, field: string): string | undefined {
  const text = asText(payload[field]).trim();
  return text === "" ? undefined : text;
}

/** `label` ends the sentence "Send ...", for example "a reason". */
export function readText(payload: JsonObject, field: string, label: string): string {
  const text = readOptionalText(payload, field);
  if (text === undefined) {
    throw new InvalidInputError(`Send ${label}.`);
  }
  return text;
}

export function readProjectKey(payload: JsonObject, field: string): string {
  const key = readOptionalText(payload, field)?.toUpperCase();
  if (key === undefined || !PROJECT_KEY.test(key)) {
    throw new InvalidInputError("Say which project. Send projectKey, such as SHOP.");
  }
  return key;
}

/** The project an issue key belongs to, or nothing when it is not an issue key. */
export function readProjectOfIssue(payload: JsonObject, field: string): string | undefined {
  return ISSUE_KEY.exec(readOptionalText(payload, field)?.toUpperCase() ?? "")?.[1];
}

export function readVersionId(payload: JsonObject): string {
  return readNumericId(payload, "versionId", "Choose a version.");
}

export function readSpaceId(payload: JsonObject): string {
  return readNumericId(payload, "spaceId", "Choose a Confluence space.");
}

export function readFindingId(payload: JsonObject): string {
  const id = readOptionalText(payload, "findingId")?.toUpperCase();
  if (id === undefined || !FINDING_ID.test(id)) {
    throw new InvalidInputError(
      "Send the id of a finding, such as R-1A2B3C4, as the check of the version gave it.",
    );
  }
  return id;
}

function readNumericId(payload: JsonObject, field: string, message: string): string {
  const id = readOptionalText(payload, field);
  if (id === undefined || !NUMERIC_ID.test(id)) {
    throw new InvalidInputError(message);
  }
  return id;
}
