import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { ProcessorBuilder, validate, ValidationTypes } from "@forge/manifest";
import { parse } from "yaml";
import { beforeAll, describe, expect, it } from "vitest";

const MANIFEST_PATH = path.resolve("manifest.yml");
const MANIFEST_DIR = path.dirname(MANIFEST_PATH);
const PLACEHOLDER_PATTERN = /TODO|FIXME|changeme|your-app|example\.com/u;
const TOOLS = ["list-versions", "check-version", "draft-release-notes", "ask-for-exception"];
const ACTION_HANDLERS = [
  "index.listVersions",
  "index.checkVersion",
  "index.draftReleaseNotes",
  "index.askForException",
];
/** Words for what only a person may do. "release notes" is a thing, not an act. */
const DECIDING = /accept|decline|undo|release(?![- ]?notes)|publish|ship(?!gate)/iu;

let manifest: Record<string, unknown>;
let modules: Record<string, unknown>;

beforeAll(async () => {
  manifest = asRecord(parse(await readFile(MANIFEST_PATH, "utf8"))) ?? {};
  modules = asRecord(manifest.modules) ?? {};
});

const listModules = (type: string): Record<string, unknown>[] =>
  asArray(modules[type]).map((entry) => asRecord(entry) ?? {});

describe("manifest.yml validity", () => {
  it("passes @forge/manifest validation apart from the app.rovo schema lag in the pinned validator", async () => {
    const result = await validate(false, MANIFEST_PATH);
    const problems = (result.errors ?? []).filter(
      (entry) =>
        (entry.level === "error" || entry.level === "warning") &&
        entry.message !== "app should NOT have additional property 'rovo'",
    );
    const knownSchemaLag = (result.errors ?? []).filter(
      (entry) => entry.message === "app should NOT have additional property 'rovo'",
    );

    // The pinned @forge/manifest 13.9.1 schema predates the required app.rovo metadata, so
    // that single error is expected until the validator is upgraded. Anything else fails.
    expect(knownSchemaLag.length).toBeLessThanOrEqual(1);
    expect(problems).toEqual([]);
    if (knownSchemaLag.length === 0) {
      expect(result.success).toBe(true);
    }
  });

  it("passes the checks of forge lint, which the validator skips after a schema error", async () => {
    const result = await ProcessorBuilder.instance()
      .withValidation(ValidationTypes.FULL)
      .withoutSchemaValidation()
      .build()
      .process(MANIFEST_PATH);

    expect(result.errors).toEqual([]);
  });

  it("gives every module its own key, across all module types", () => {
    const keys = Object.keys(modules).flatMap((type) =>
      listModules(type).map(({ key }) => asString(key) ?? ""),
    );

    expect(keys.length).toBeGreaterThan(10);
    expect(keys.filter((key, index) => keys.indexOf(key) !== index)).toEqual([]);
  });

  it("declares app.rovo discovery metadata within the documented limits", () => {
    const rovo = asRecord(asRecord(manifest.app)?.rovo);
    const tag = asString(rovo?.tag) ?? "";
    const description = asString(rovo?.description) ?? "";
    const keywords = asArray(rovo?.keywords);

    expect(tag).toBe("shipgate");
    expect(tag.length).toBeLessThanOrEqual(8);
    expect(description.length).toBeLessThanOrEqual(100);
    expect(keywords.length).toBeGreaterThan(0);
    const combined = keywords.reduce<number>(
      (total, keyword) => total + (asString(keyword) ?? "").length,
      0,
    );
    expect(combined).toBeLessThanOrEqual(50);
  });

  it("deploys the bundle the build writes, without another build step", () => {
    const app = asRecord(manifest.app);

    expect(asString(app?.id)).toMatch(/^ari:cloud:ecosystem::app\//u);
    expect(asRecord(app?.runtime)?.name).toBe("nodejs24.x");
    expect(app?.package).toEqual({ bundler: "manual@2026", path: "dist" });
    expect(app?.compatibility).toEqual({
      jira: { required: true },
      confluence: { required: false },
    });
  });

  it("asks only for the access its features use, and calls nothing outside Atlassian", () => {
    const permissions = asRecord(manifest.permissions);

    expect(asArray(permissions?.scopes)).toEqual([
      "read:jira-work",
      "write:jira-work",
      "read:project-version:jira",
      "write:project-version:jira",
      "delete:project-version:jira",
      "search:confluence",
      "read:page:confluence",
      "write:page:confluence",
      "delete:page:confluence",
      "read:space:confluence",
      "read:label:confluence",
      "write:label:confluence",
      "storage:app",
      "report:personal-data",
    ]);
    expect(permissions?.external).toBeUndefined();
  });
});

describe("manifest.yml wiring", () => {
  it("puts one page called ShipGate under Apps, for everyone who does not know the other one", () => {
    expect(listModules("jira:globalPage")).toEqual([
      {
        key: "home",
        title: "ShipGate",
        icon: "resource:screens;icon.svg",
        resource: "screens",
        resolver: { function: "resolver" },
      },
    ]);
  });

  it("puts one page called ShipGate into every project", () => {
    expect(listModules("jira:projectPage")).toEqual([
      {
        key: "releases",
        title: "ShipGate",
        icon: "resource:screens;icon.svg",
        resource: "screens",
        resolver: { function: "resolver" },
      },
    ]);
  });

  it("offers the same four actions to Rovo and to other agents", () => {
    expect(listModules("action").map(({ key }) => key)).toEqual(TOOLS);
    expect(listModules("rovo:mcp").map(({ tools }) => tools)).toEqual([TOOLS]);
    const [agent] = listModules("rovo:agent");
    expect(agent?.actions).toEqual(TOOLS);
    expect((asString(agent?.name) ?? "").length).toBeLessThanOrEqual(30);
    for (const starter of asArray(agent?.conversationStarters)) {
      expect((asString(starter) ?? "").length).toBeLessThanOrEqual(85);
    }
  });

  it("lets only one action write, and that one only asks", () => {
    expect(listModules("action").map(({ key, actionVerb }) => [key, actionVerb])).toEqual([
      ["list-versions", "GET"],
      ["check-version", "GET"],
      ["draft-release-notes", "GET"],
      ["ask-for-exception", "CREATE"],
    ]);
  });

  it("gives no action a way to accept, decline, undo or release", () => {
    const functions = new Map(listModules("function").map((entry) => [entry.key, entry]));

    for (const action of listModules("action")) {
      const reached = functions.get(action.function);
      expect(ACTION_HANDLERS).toContain(reached?.handler);
      expect(action.function).not.toBe("resolver");
      expect(action.resolver).toBeUndefined();
      expect(asString(action.key)).not.toMatch(DECIDING);
      expect(asString(action.function)).not.toMatch(DECIDING);
      expect(asString(reached?.handler)?.replace("index.", "")).not.toMatch(DECIDING);
    }
  });

  it("tells every agent that it cannot decide", () => {
    const [agent] = listModules("rovo:agent");
    const ask = listModules("action").find(({ key }) => key === "ask-for-exception");

    expect(asString(agent?.prompt)).toContain("You cannot accept, decline or undo an exception");
    expect(asString(ask?.description)).toContain("Only a person in Jira can accept it");
  });

  it("reports the stored account ids once a week with a function of its own", () => {
    expect(listModules("scheduledTrigger")).toEqual([
      { key: "account-report", function: "run-account-report", interval: "week" },
    ]);
    expect(listModules("function")).toContainEqual({
      key: "run-account-report",
      handler: "index.reportAccounts",
    });
    expect(listModules("action").map((action) => action.function)).not.toContain(
      "run-account-report",
    );
  });

  it("resolves every function handler to an export on the entrypoint", async () => {
    const entrypoint = (await import("@/index")) as unknown as Record<string, unknown>;

    expect(listModules("function")).not.toHaveLength(0);
    for (const definition of listModules("function")) {
      const [moduleName, exportName] = (asString(definition.handler) ?? "").split(".");
      expect(moduleName).toBe("index");
      expect(exportName ?? "").not.toBe("");
      expect(entrypoint[exportName ?? ""]).toBeDefined();
    }
  });

  it("resolves every resource to an existing app path", () => {
    const resources = asArray(manifest.resources);

    expect(resources).not.toHaveLength(0);
    for (const resource of resources) {
      const resourcePath = asString(asRecord(resource)?.path) ?? "";
      expect(existsSync(path.resolve(MANIFEST_DIR, resourcePath)), resourcePath).toBe(true);
    }
  });

  it("leaves zero placeholders behind in the manifest and both apps", async () => {
    const files = [
      MANIFEST_PATH,
      ...(await collectSourceFiles(path.resolve("src"))),
      ...(await collectSourceFiles(path.resolve("../ui/src"))),
    ];
    const offenders: string[] = [];

    for (const file of files) {
      const contents = await readFile(file, "utf8");
      const match = PLACEHOLDER_PATTERN.exec(contents);
      if (match !== null) {
        offenders.push(`${path.relative(MANIFEST_DIR, file)}: ${match[0]}`);
      }
    }

    expect(offenders).toEqual([]);
  });
});

async function collectSourceFiles(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && /\.(?:ts|tsx|ya?ml|json)$/u.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
