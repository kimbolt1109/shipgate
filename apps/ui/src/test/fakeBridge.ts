import type { ResolverAnswers } from "@shipgate/core";

import type { Bridge } from "@/lib/bridge";

type Payload = Readonly<Record<string, string>>;

/** What each question gets: an answer, a refusal, or a function that picks or delays one. */
type PreparedAnswers = {
  [Name in keyof ResolverAnswers]?:
    | ResolverAnswers[Name]
    | Error
    | ((
        payload: Payload,
      ) => ResolverAnswers[Name] | Error | Promise<ResolverAnswers[Name] | Error>);
};

export interface FakeBridge extends Bridge {
  readonly asked: (readonly [name: string, payload: Payload])[];
  readonly opened: string[];
  readonly agentQuestions: string[];
}

/** A bridge with prepared answers. A question nobody prepared is refused. */
export function createFakeBridge(
  answers: PreparedAnswers,
  { moduleKey = "releases", hasAgent = false } = {},
): FakeBridge {
  const asked: FakeBridge["asked"] = [];
  const opened: string[] = [];
  const agentQuestions: string[] = [];
  return {
    moduleKey,
    siteUrl: "https://shop.invalid",
    asked,
    opened,
    agentQuestions,
    ask: async <Name extends keyof ResolverAnswers>(name: Name, payload: Payload = {}) => {
      asked.push([name, payload]);
      const prepared = name in answers ? answers[name] : new Error(`nothing prepared for ${name}`);
      const answer = await (typeof prepared === "function" ? prepared(payload) : prepared);
      if (answer instanceof Error) {
        throw answer;
      }
      return answer as ResolverAnswers[Name];
    },
    open: (address) => void opened.push(address),
    hasAgent: async () => hasAgent,
    askAgent: async (question) => void agentQuestions.push(question),
  };
}
