import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { builtinModules, createRequire } from "node:module";
import path from "node:path";

import type { Reply } from "@shipgate/core";
import { NeedsAuthenticationError } from "@forge/api";
import { parse } from "yaml";
import { beforeEach, describe, expect, it, vi } from "vitest";

const forge = vi.hoisted(() => ({
  respond: (async () => new Response("{}")) as (path: string) => Promise<Response>,
  report: vi.fn(),
  stored: [] as { key: string; value: unknown }[],
}));

vi.mock("@forge/api", async (importOriginal) => {
  const request = (route: { value: string }) => forge.respond(decodeURIComponent(route.value));
  const client = () => ({ requestJira: request, requestConfluence: request });
  return {
    ...(await importOriginal<typeof import("@forge/api")>()),
    default: { asApp: client, asUser: client },
    privacy: { reportPersonalData: forge.report },
  };
});

vi.mock("@forge/kvs", async (importOriginal) => {
  const createQuery = (prefix = ""): unknown => ({
    where: (_key: "key", condition: { values: string[] }) => createQuery(condition.values[0]),
    limit: () => createQuery(prefix),
    getMany: async () => ({ results: forge.stored.filter(({ key }) => key.startsWith(prefix)) }),
  });
  return {
    ...(await importOriginal<typeof import("@forge/kvs")>()),
    kvs: { get: async () => undefined, query: () => createQuery() },
  };
});

import * as entrypoint from "@/index";

const BUNDLE_PATH = path.resolve("dist/index.cjs");
const CONTEXT = { extension: { project: { key: "SHOP" } } };
const PRINCIPAL = { principal: { accountId: "me" } };

async function readHandlerNames(): Promise<string[]> {
  const manifest = parse(await readFile("manifest.yml", "utf8")) as {
    modules: { function: { handler: string }[] };
  };
  return manifest.modules.function.map(({ handler }) => handler.replace(/^index\./u, ""));
}

function invoke(functionKey: string, payload: object = {}): Promise<Reply<unknown>> {
  return entrypoint.resolver(
    { call: { functionKey, payload }, context: CONTEXT } as unknown as Parameters<
      typeof entrypoint.resolver
    >[0],
    PRINCIPAL,
  ) as Promise<Reply<unknown>>;
}

/** A project that the caller may browse and nothing else. */
async function answerAsSite(route: string): Promise<Response> {
  if (route.startsWith("/rest/api/3/project/SHOP/version")) {
    return Response.json({ isLast: true, values: [] });
  }
  if (route.startsWith("/rest/api/3/project/SHOP")) {
    return Response.json({ id: "10000", key: "SHOP", name: "Online shop" });
  }
  if (route.startsWith("/rest/api/3/permissions/check")) {
    return Response.json({
      projectPermissions: [{ permission: "BROWSE_PROJECTS", projects: [10000] }],
    });
  }
  return Response.json({ results: [], _links: {} });
}

beforeEach(() => {
  forge.respond = answerAsSite;
  forge.report.mockReset();
  forge.stored.length = 0;
});

describe("the functions Forge calls", () => {
  it("are exactly the ones the manifest names", async () => {
    expect(Object.keys(entrypoint).sort()).toEqual((await readHandlerNames()).sort());
  });

  it("answer the page for the project and person that Forge names", async () => {
    expect(await invoke("listVersions", { projectKey: "OTHER", accountId: "boss" })).toEqual({
      ok: true,
      data: {
        projectKey: "SHOP",
        projectName: "Online shop",
        versions: [],
        unreleasedCount: 0,
        isConfluenceConnected: true,
      },
    });
  });

  it("answer an action in plain words", async () => {
    expect(await entrypoint.listVersions({ projectKey: "shop" }, PRINCIPAL)).toEqual({
      project: "SHOP",
      versions: [],
      unreleasedVersions: 0,
    });
    expect(await entrypoint.checkVersion({ projectKey: "SHOP" }, PRINCIPAL)).toEqual({
      error: "SHOP has no unreleased version. Create one under Releases in Jira.",
    });
    expect(await entrypoint.draftReleaseNotes({}, PRINCIPAL)).toEqual({
      error: "Say which project. Send projectKey, such as SHOP.",
    });
    expect(await entrypoint.askForException({ projectKey: "SHOP" }, {})).toEqual({
      error: "ShipGate needs to know who is asking. Sign in and try again.",
    });
  });

  it.each([
    ["a resolver", () => invoke("listVersions")],
    ["an action", () => entrypoint.listVersions({ projectKey: "SHOP" }, PRINCIPAL)],
  ])("let Forge ask for consent from %s", async (_from, call) => {
    forge.respond = () =>
      Promise.reject(new NeedsAuthenticationError("Authentication Required", "service"));

    await expect(call()).rejects.toThrow(NeedsAuthenticationError);
  });

  it("explain a refusal in the words Atlassian used, with what to do", async () => {
    forge.respond = async () =>
      new Response(JSON.stringify({ errorMessages: ["Your trial has ended."] }), { status: 402 });

    expect(await invoke("listVersions")).toEqual({
      ok: false,
      error: {
        code: "SOURCE_UNAVAILABLE",
        message:
          "Could not read the project SHOP. Your trial has ended. Try again, and ask an admin of the site if it keeps happening.",
      },
    });
  });

  it("log a bug without showing its details to the person", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    forge.respond = () => Promise.reject(new RangeError("secret internals"));

    const reply = await invoke("listVersions");

    expect(JSON.stringify(reply)).toContain("Something went wrong in ShipGate.");
    expect(JSON.stringify(reply)).not.toContain("secret internals");
    expect(log.mock.calls.join()).toContain("RangeError: secret internals");
    log.mockRestore();
  });
});

describe("the weekly job", () => {
  const stored = {
    key: "request:1:abc",
    value: { accountId: "5b10-secret-id", createdAtIso: "2026-12-01T00:00:00.000Z" },
  };

  it("reports the stored accounts", async () => {
    forge.stored.push(stored);
    forge.report.mockResolvedValue([]);

    await entrypoint.reportAccounts();

    // The stub gives the same entry for each kind of decision.
    expect(forge.report).toHaveBeenCalledWith([
      { accountId: "5b10-secret-id", updatedAt: "2026-12-01T00:00:00.000Z" },
    ]);
  });

  it.each([
    [{ status: 503, accountId: "5b10-secret-id" }, "status 503"],
    [new TypeError("could not send 5b10-secret-id"), "TypeError"],
    ["5b10-secret-id", "unknown"],
  ])("logs a failed report without account ids (%#)", async (failure, reason) => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    forge.stored.push(stored);
    forge.report.mockRejectedValue(failure);

    await expect(entrypoint.reportAccounts()).resolves.toBeUndefined();

    expect(log.mock.calls.join()).toContain(`"reason":"${reason}"`);
    expect(log.mock.calls.join()).not.toContain("5b10-secret-id");
    log.mockRestore();
  });
});

/** Forge uploads this file as it is, and its CLI does not notice a missing module. */
describe("the bundle that is deployed", () => {
  it("exports every handler and needs nothing that Node does not have", async () => {
    expect(existsSync(BUNDLE_PATH), "run the build before the tests").toBe(true);
    const bundle = createRequire(BUNDLE_PATH)(BUNDLE_PATH) as Record<string, unknown>;

    for (const name of await readHandlerNames()) {
      expect(typeof bundle[name], name).toBe("function");
    }
    const source = await readFile(BUNDLE_PATH, "utf8");
    const required = [...source.matchAll(/\brequire\("([^"]+)"\)/gu)].map(
      (match) => match[1] ?? "",
    );
    const missing = required.filter((name) => !builtinModules.includes(name.replace("node:", "")));
    expect(missing).toEqual([]);
    expect(source).not.toContain("createMemorySite");
    expect(source).not.toContain("shop.invalid");
  });

  /** The deployed app must never be able to answer from invented data. */
  it("is built from sources that never reach the in-memory site", async () => {
    const seen = new Set<string>();
    const pending = [path.resolve("src/index.ts")];
    for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
      if (seen.has(file)) {
        continue;
      }
      seen.add(file);
      const source = await readFile(file, "utf8");
      for (const [, target = ""] of source.matchAll(
        /(?:from|import\(|import)\s*"((?:@|\.)\/[^"]+)"/gu,
      )) {
        const base = target.startsWith("@/") ? path.resolve("src") : path.dirname(file);
        pending.push(`${path.join(base, target.replace(/^(?:@|\.)\//u, ""))}.ts`);
      }
    }

    const reached = [...seen].map((file) => path.basename(file));
    expect(reached).toContain("atlassianAdapters.ts");
    expect(reached).toContain("releaseService.ts");
    expect(reached).not.toContain("memorySite.ts");
  });
});
