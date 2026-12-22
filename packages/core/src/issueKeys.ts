/** A whole word only, and not the start of a number such as API-2.0. */
const ISSUE_KEY = /(?<![\p{L}\p{N}_])([A-Z][A-Z0-9_]*)-\d+(?![\p{L}\p{N}_]|\.\d)/gu;

/** Keys of one project that the text mentions, each once, in order of appearance. */
export function findIssueKeys(text: string, projectKey: string): string[] {
  const keys = [...text.matchAll(ISSUE_KEY)]
    .filter((match) => match[1] === projectKey)
    .map((match) => match[0]);
  return [...new Set(keys)];
}
