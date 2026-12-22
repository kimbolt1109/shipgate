/**
 * Stands where `@forge/api` talks to Atlassian, for the adapter tests. It remembers who asked
 * for what, and answers with whatever the test prepared. Nothing but tests imports it.
 */

export interface SentRequest {
  readonly identity: "app" | "user";
  readonly method: string;
  readonly path: string;
  readonly body: unknown;
}

type Answer = Response | Error | ((request: SentRequest) => Response);

export const atlassian = {
  requests: [] as SentRequest[],
  answer: ((request: SentRequest): Response => {
    throw new Error(`nothing prepared for ${request.path}`);
  }) as (request: SentRequest) => Response | Error,
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

/** Answers by the first path that the request starts with. Anything else fails the test. */
export function answerWith(answers: Record<string, Answer>): void {
  atlassian.answer = (request) => {
    const answer = Object.entries(answers).find(([start]) => request.path.startsWith(start))?.[1];
    if (answer === undefined) {
      throw new Error(`nothing prepared for ${request.path}`);
    }
    if (typeof answer === "function") {
      return answer(request);
    }
    // A body can be read only once, and a test may ask twice.
    return answer instanceof Response ? answer.clone() : answer;
  };
}

/** What `vi.mock("@forge/api")` puts in place of the default export. */
export function createStubbedApi() {
  const createClient = (identity: SentRequest["identity"]) => {
    const send = async (route: { value: string }, init?: { method?: string; body?: string }) => {
      const request = {
        identity,
        method: init?.method ?? "GET",
        path: decodeURIComponent(route.value),
        body: init?.body === undefined ? undefined : (JSON.parse(init.body) as unknown),
      };
      atlassian.requests.push(request);
      const answer = atlassian.answer(request);
      if (answer instanceof Error) {
        throw answer;
      }
      return answer;
    };
    return { requestJira: send, requestConfluence: send };
  };
  return { asApp: () => createClient("app"), asUser: () => createClient("user") };
}
