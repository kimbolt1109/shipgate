import { describe, expect, it } from "vitest";

import type { AdfNode } from "./adf";
import { findReleaseNotes } from "./releaseNotes";

const text = (value: string, ...marks: AdfNode[]) => ({ type: "text", text: value, marks });
const paragraph = (...content: AdfNode[]) => ({ type: "paragraph", content });
const card = (type: string, key: string) => ({
  type,
  attrs: { url: `https://example.atlassian.net/browse/${key}` },
});
const page = (pageId: string, title: string, ...content: AdfNode[]) => ({
  pageId,
  title,
  body: { type: "doc", content },
});

describe("findReleaseNotes", () => {
  it("finds keys in text, code, link addresses and cards", () => {
    const link = { type: "link", attrs: { href: "https://example.atlassian.net/browse/SHOP-4" } };
    const notes = findReleaseNotes(
      [
        page(
          "1",
          "Release notes 1.4.0",
          paragraph(text("SHOP-1 "), text("SHOP-2", { type: "code" })),
          { type: "codeBlock", content: [text("fix(SHOP-3): retry")] },
          paragraph(text("payments", link), text(" "), card("inlineCard", "SHOP-5")),
          card("blockCard", "SHOP-6"),
        ),
      ],
      "1.4.0",
      "SHOP",
    );

    expect([...notes.mentions.keys()].sort()).toEqual([
      "SHOP-1",
      "SHOP-2",
      "SHOP-3",
      "SHOP-4",
      "SHOP-5",
      "SHOP-6",
    ]);
  });

  it("reads every page that names the version, and remembers the first that has a key", () => {
    const notes = findReleaseNotes(
      [
        page("1", "Release notes 1.4.0", paragraph(text("SHOP-1"))),
        page("2", "Release notes 1.4.1", paragraph(text("SHOP-7"))),
        page("3", "1.4.0 for partners", paragraph(text("SHOP-1 SHOP-2 PAY-3"))),
      ],
      "1.4.0",
      "SHOP",
    );
    const first = { pageId: "1", title: "Release notes 1.4.0" };
    const second = { pageId: "3", title: "1.4.0 for partners" };

    expect(notes.pages).toEqual([first, second]);
    expect([...notes.mentions]).toEqual([
      ["SHOP-1", first],
      ["SHOP-2", second],
    ]);
  });

  it("finds nothing when no title names the version", () => {
    const notes = findReleaseNotes(
      [page("1", "Release notes 11.4.0", paragraph(text("SHOP-1")))],
      "1.4.0",
      "SHOP",
    );

    expect(notes.pages).toEqual([]);
    expect(notes.mentions.size).toBe(0);
  });
});
