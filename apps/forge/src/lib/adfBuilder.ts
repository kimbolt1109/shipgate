import type { AdfNode } from "@shipgate/core";

export function createDocument(...content: AdfNode[]): AdfNode {
  return { type: "doc", version: 1, content };
}

export function createHeading(text: string): AdfNode {
  return { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text }] };
}

export function createParagraph(text: string): AdfNode {
  return { type: "paragraph", content: [{ type: "text", text }] };
}

export function createBulletList(...lines: string[]): AdfNode {
  return {
    type: "bulletList",
    content: lines.map((line) => ({ type: "listItem", content: [createParagraph(line)] })),
  };
}

/** The first row is the header. */
export function createTable(header: readonly string[], ...rows: (readonly string[])[]): AdfNode {
  const createRow = (cells: readonly string[], cellType: "tableHeader" | "tableCell"): AdfNode => ({
    type: "tableRow",
    content: cells.map((cell) => ({ type: cellType, content: [createParagraph(cell)] })),
  });
  return {
    type: "table",
    content: [createRow(header, "tableHeader"), ...rows.map((row) => createRow(row, "tableCell"))],
  };
}
