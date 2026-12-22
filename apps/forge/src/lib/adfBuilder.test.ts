import { describe, expect, it } from "vitest";

import {
  createBulletList,
  createDocument,
  createHeading,
  createParagraph,
  createTable,
} from "./adfBuilder";

describe("building Atlassian documents", () => {
  it("wraps blocks in a document of version 1", () => {
    expect(createDocument(createHeading("News"), createParagraph("Text"))).toEqual({
      type: "doc",
      version: 1,
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "News" }] },
        { type: "paragraph", content: [{ type: "text", text: "Text" }] },
      ],
    });
  });

  it("puts each line of a list into an item of its own", () => {
    expect(createBulletList("a", "b")).toEqual({
      type: "bulletList",
      content: [
        { type: "listItem", content: [createParagraph("a")] },
        { type: "listItem", content: [createParagraph("b")] },
      ],
    });
  });

  it("builds a table whose first row is the header", () => {
    expect(createTable(["Day"], ["2026-12-24"])).toEqual({
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [{ type: "tableHeader", content: [createParagraph("Day")] }],
        },
        {
          type: "tableRow",
          content: [{ type: "tableCell", content: [createParagraph("2026-12-24")] }],
        },
      ],
    });
  });
});
