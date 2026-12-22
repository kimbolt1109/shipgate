import { NeedsAuthenticationError, ProxyRequestError } from "@forge/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createDocument, createParagraph } from "@/lib/adfBuilder";

import { createConfluencePages } from "./confluencePages";
import { answerWith, atlassian, json } from "./stubbedAtlassian";

vi.mock("@forge/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@forge/api")>()),
  default: (await import("./stubbedAtlassian")).createStubbedApi(),
}));

const SEARCH = "/wiki/rest/api/content/search";
const PAGES = "/wiki/api/v2/pages?";
const BODY = createDocument(createParagraph("SHOP-1"));
const confluence = createConfluencePages();

beforeEach(() => {
  atlassian.requests.length = 0;
});

function describePage(id: string, createdAt: string): object {
  return {
    id,
    title: `Page ${id}`,
    createdAt,
    body: { atlas_doc_format: { value: JSON.stringify(BODY) } },
  };
}

describe("the pages ShipGate reads", () => {
  it("follows the search, adds the known pages and returns them oldest first", async () => {
    let searches = 0;
    answerWith({
      [SEARCH]: () => {
        searches += 1;
        return searches === 1
          ? json({
              results: [{ id: "11" }, { id: "12" }],
              _links: { next: "/rest/api/content/search?cql=x&limit=250&cursor=next%3Dpage" },
            })
          : json({ results: [{ id: "13" }], _links: {} });
      },
      [PAGES]: json({
        results: [
          describePage("13", "2026-03-01T00:00:00Z"),
          describePage("11", "2026-01-01T00:00:00Z"),
          describePage("99", "2026-02-01T00:00:00Z"),
        ],
      }),
    });

    const pages = await confluence.listPages("release-notes", ["99", "11"]);

    expect(pages?.map(({ pageId }) => pageId)).toEqual(["11", "99", "13"]);
    expect(pages?.[0]).toEqual({ pageId: "11", title: "Page 11", body: BODY });
    const search = `${SEARCH}?cql=label = "release-notes" and type = page order by created asc&limit=250`;
    expect(atlassian.requests.map(({ identity, path }) => [identity, path])).toEqual([
      ["app", search],
      ["app", `${search}&cursor=next=page`],
      ["app", `${PAGES}id=11,12,13,99&status=current&body-format=atlas_doc_format&limit=100`],
    ]);
  });

  it("searches for the label it was asked for", async () => {
    answerWith({ [SEARCH]: json({ results: [], _links: {} }) });

    expect(await confluence.listPages("release-freeze", [])).toEqual([]);
    expect(atlassian.requests.map(({ path }) => path)).toEqual([
      expect.stringContaining('label = "release-freeze"'),
    ]);
  });

  it("loads the bodies in batches of a hundred", async () => {
    const results = Array.from({ length: 150 }, (_, index) => ({ id: String(index) }));
    answerWith({
      [SEARCH]: json({ results, _links: {} }),
      [PAGES]: json({ results: [] }),
    });

    await confluence.listPages("release-notes", []);

    expect(atlassian.requests).toHaveLength(3);
  });

  it("keeps a page without a body empty instead of failing", async () => {
    answerWith({
      [SEARCH]: json({ results: [{ id: "1" }], _links: {} }),
      [PAGES]: json({ results: [{ id: "1", title: "Bare" }] }),
    });

    expect(await confluence.listPages("release-notes", [])).toEqual([
      { pageId: "1", title: "Bare", body: null },
    ]);
  });

  it.each([
    json({ message: "no access" }, 401),
    json({ message: "no access" }, 403),
    json({ message: "not installed" }, 404),
    new ProxyRequestError(403, "NOT_INSTALLED"),
  ])("says null when Confluence turns the app away (%#)", async (refusal) => {
    answerWith({ [SEARCH]: refusal });

    expect(await confluence.listPages("release-notes", ["1"])).toBeNull();
  });

  it("does not mistake a broken Confluence for one that is not connected", async () => {
    answerWith({ [SEARCH]: json({ message: "Search is being rebuilt." }, 503) });

    await expect(confluence.listPages("release-notes", [])).rejects.toThrow(
      "Could not read the release-notes pages. Search is being rebuilt. Wait a minute, then try again.",
    );
  });

  it("refuses a site with more labelled pages than it reads", async () => {
    const results = Array.from({ length: 1001 }, (_, index) => ({ id: String(index) }));
    answerWith({ [SEARCH]: json({ results, _links: {} }) });

    await expect(confluence.listPages("release-notes", [])).rejects.toThrow("more than 1000");
  });

  it("lets a request for consent through", async () => {
    answerWith({ [SEARCH]: new NeedsAuthenticationError("Consent", "service") });

    await expect(confluence.listPages("release-notes", [])).rejects.toThrow(
      NeedsAuthenticationError,
    );
  });
});
