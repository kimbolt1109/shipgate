import { describe, expect, it } from "vitest";

import {
  flattenBlocks,
  readAdfContent,
  readAdfText,
  readChildren,
  readNode,
  type AdfNode,
} from "./adf";

const text = (value: string, ...marks: AdfNode[]) => ({ type: "text", text: value, marks });
const paragraph = (...content: AdfNode[]) => ({ type: "paragraph", content });
const doc = (...content: AdfNode[]) => ({ type: "doc", content });
const date = (timestamp: unknown) => ({ type: "date", attrs: { timestamp } });
const status = (value: string) => ({ type: "status", attrs: { text: value } });

describe("readNode and readChildren", () => {
  it("take objects only", () => {
    expect(readNode({ type: "doc" })).toEqual({ type: "doc" });
    expect([readNode(null), readNode("text"), readNode([])]).toEqual([null, null, null]);
    expect(readChildren({ content: [1, null, { type: "rule" }] })).toEqual([{ type: "rule" }]);
    expect(readChildren({ content: "none" })).toEqual([]);
  });
});

describe("flattenBlocks", () => {
  it("opens panels and expands", () => {
    const body = doc({
      type: "panel",
      content: [{ type: "expand", content: [paragraph(text("inside"))] }],
    });

    expect(flattenBlocks(body).map((block) => block.type)).toEqual(["paragraph"]);
  });
});

describe("readAdfText", () => {
  it("reads a date node as the day, the way people insert one with /date", () => {
    expect(readAdfText(date("1798070400000"))).toBe("2026-12-24");
  });

  it("reads nothing from a date node without a usable timestamp", () => {
    expect([date(""), date("soon"), date(undefined)].map(readAdfText)).toEqual(["", "", ""]);
  });

  it("keeps two dates side by side apart", () => {
    const line = paragraph(date("1798070400000"), date("1798848000000"));

    expect(readAdfText(line)).toBe("2026-12-24 2027-01-02");
  });

  it("keeps a lozenge or a mention apart from the word next to it", () => {
    const mention = { type: "mention", attrs: { text: "@Kim" } };

    expect(readAdfText(paragraph(text("SHOP-1"), status("DONE"), text("by"), mention))).toBe(
      "SHOP-1 DONE by Kim",
    );
  });

  it("leaves punctuation after a lozenge where it is", () => {
    expect(readAdfText(paragraph(status("DONE"), text(".")))).toBe("DONE.");
  });

  it("does not split a word that only changes its marks", () => {
    expect(readAdfText(paragraph(text("SHOP-"), text("12", { type: "strong" })))).toBe("SHOP-12");
  });
});

describe("readAdfContent", () => {
  it("keeps links, code and the words apart", () => {
    const body = doc(
      paragraph(
        text("See "),
        text("this", { type: "link", attrs: { href: "https://a.example/browse/SHOP-1" } }),
        text(" "),
        text("retry()", { type: "code" }),
        { type: "hardBreak" },
        { type: "inlineCard", attrs: { url: "https://a.example/browse/SHOP-2" } },
      ),
      { type: "codeBlock", content: [text("git log")] },
    );

    expect(readAdfContent(body)).toEqual({
      text: "See this `retry()`\nhttps://a.example/browse/SHOP-2",
      links: ["https://a.example/browse/SHOP-1", "https://a.example/browse/SHOP-2"],
      codeBlocks: ["git log"],
    });
  });

  it("reads nothing from what is not a document", () => {
    expect(readAdfContent("plain")).toEqual({ text: "", links: [], codeBlocks: [] });
  });
});
