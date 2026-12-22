import { SourceUnavailableError } from "@shipgate/core";
import { ProxyRequestError, type APIResponse } from "@forge/api";

import { asList, asObject, asText } from "@/lib/json";

/**
 * Waits for an answer and reads it. A refusal becomes an error that repeats what Atlassian
 * said. `action` completes the sentence "Could not ...", for example "read the versions".
 */
export async function readJson(request: Promise<APIResponse>, action: string): Promise<unknown> {
  const response = await request.catch((error: unknown) => {
    if (error instanceof ProxyRequestError) {
      throw new SourceUnavailableError(
        `Could not ${action}. Atlassian refused the request (${error.errorCode}). ${describeNextStep(error.status)}`,
        error.status,
      );
    }
    throw error;
  });
  const text = await response.text();
  if (!response.ok) {
    const reasons =
      readReasons(text) || `Atlassian answered with status ${String(response.status)}.`;
    throw new SourceUnavailableError(
      `Could not ${action}. ${reasons} ${describeNextStep(response.status)}`,
      response.status,
    );
  }
  return text === "" ? null : (JSON.parse(text) as unknown);
}

export function isRefusal(error: unknown, ...statuses: number[]): boolean {
  return (
    error instanceof SourceUnavailableError &&
    error.sourceStatus !== null &&
    statuses.includes(error.sourceStatus)
  );
}

function describeNextStep(status: number): string {
  if (status === 401 || status === 403) {
    return "Ask an admin of the site for the permission, then try again.";
  }
  return status === 429 || status >= 500
    ? "Wait a minute, then try again."
    : "Try again, and ask an admin of the site if it keeps happening.";
}

/** Jira and both Confluence API versions each have their own shape for an error. */
function readReasons(text: string): string {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return "";
  }
  const { errorMessages, errors, message } = asObject(body);
  return [
    ...asList(errorMessages),
    ...Object.values(asObject(errors)),
    ...asList(errors).map((error) => asObject(error).title),
    message,
  ]
    .map(asText)
    .filter((reason) => reason !== "")
    .join(" ");
}
