import { describe, expect, it } from "vitest";

import type { AdfNode } from "./adf";
import { readFreezePage } from "./freezePages";

const text = (value: string) => ({ type: "text", text: value });
const paragraph = (value: string) => ({ type: "paragraph", content: [text(value)] });
const block = (type: string, ...content: AdfNode[]) => ({ type, content });
const item = (value: string, ...nested: AdfNode[]) =>
  block("listItem", paragraph(value), ...nested);
const list = (...items: AdfNode[]) => block("bulletList", ...items);
const tableRow = (...cells: string[]) =>
  block("tableRow", ...cells.map((cell) => block("tableCell", paragraph(cell))));
const day = (milliseconds: number) => ({
  type: "date",
  attrs: { timestamp: String(milliseconds) },
});

const PAGE = { pageId: "9", title: "Release freezes" };
const read = (...content: AdfNode[]) => readFreezePage({ ...PAGE, body: { type: "doc", content } });
const window = (firstDay: string, lastDay: string, reason: string) => ({
  page: PAGE,
  firstDay,
  lastDay,
  reason,
});
const WINTER = window("2027-01-21", "2027-01-28", "Winter sale");
const EXAMPLE = "such as 2026-12-24 to 2027-01-02";

describe("readFreezePage", () => {
  it("reads a table row with the dates in two cells and the reason in a third", () => {
    const table = block(
      "table",
      tableRow("From", "To", "Reason"),
      tableRow("2027-01-21", "2027-01-28", "Winter sale"),
    );

    expect(read(table)).toEqual({ page: PAGE, windows: [WINTER], problems: [] });
  });

  it("joins the other cells of a row and drops those that only say from or to", () => {
    const table = block(
      "table",
      tableRow("From", "2027-01-21", "to", "2027-01-28", "Winter sale", "Owner: Kim"),
    );

    expect(read(table).windows[0]?.reason).toBe("Winter sale, Owner: Kim");
  });

  it("reads a list item and a paragraph", () => {
    const page = read(
      list(item("2027-01-21 to 2027-01-28: Winter sale")),
      paragraph("2027-03-01 to 2027-03-02: Audit"),
    );

    expect(page.windows).toEqual([WINTER, window("2027-03-01", "2027-03-02", "Audit")]);
    expect(page.problems).toEqual([]);
  });

  it("takes the items of a nested list as items of their own", () => {
    const page = read(
      list(item("2027-03-01 to 2027-03-02 Audit", list(item("2027-01-21 to 2027-01-28")))),
    );

    expect(page.windows).toEqual([
      window("2027-03-01", "2027-03-02", "Audit"),
      window("2027-01-21", "2027-01-28", ""),
    ]);
  });

  it("reads action items, also nested ones", () => {
    const task = (value: string) => block("taskItem", text(value));
    const page = read(
      block(
        "taskList",
        task("2027-03-01 to 2027-03-02 Audit"),
        block("taskList", task("2027-01-21 to 2027-01-28 Winter sale")),
      ),
    );

    expect(page.windows).toHaveLength(2);
    expect(page.problems).toEqual([]);
  });

  it("looks inside a panel", () => {
    const page = read(block("panel", paragraph("2027-01-21 to 2027-01-28: Winter sale")));

    expect(page.windows).toEqual([WINTER]);
  });

  it("reads dates inserted with /date", () => {
    const line = block(
      "paragraph",
      day(Date.UTC(2027, 0, 21)),
      text(" to "),
      day(Date.UTC(2027, 0, 28)),
      text(" Winter sale"),
    );

    expect(read(line).windows).toEqual([WINTER]);
  });

  it("takes a window of one day", () => {
    expect(read(paragraph("2027-01-21 to 2027-01-21")).windows).toEqual([
      window("2027-01-21", "2027-01-21", ""),
    ]);
  });

  it.each([
    ["2027-01-21 to 2027-01-28: Winter sale", "Winter sale"],
    ["From 2027-01-21 until 2027-01-28 - Winter sale.", "Winter sale"],
    ["Winter sale (2027-01-21 to 2027-01-28).", "Winter sale"],
    ["Winter sale: 2027-01-21 – 2027-01-28", "Winter sale"],
    ["between 2027-01-21 and 2027-01-28, Winter sale", "Winter sale"],
    ["2027-01-21-2027-01-28 | Winter sale", "Winter sale"],
    [
      "No deploys from 2027-01-21 to 2027-01-28 because of the audit",
      "No deploys because of the audit",
    ],
    ["Toronto 2027-01-21 to 2027-01-28", "Toronto"],
    ["2027-01-21 to 2027-01-28 Move to the new year-end system", "Move to the new year-end system"],
    ["2027-01-21 to 2027-01-28: Winter sale (https://example.com/2027-01-05)", "Winter sale"],
    ["2027-01-21 to 2027-01-28", ""],
  ])("takes the reason from %s", (line, reason) => {
    expect(read(paragraph(line)).windows[0]?.reason).toBe(reason);
  });

  it("ignores text without dates, and a date inside an address", () => {
    const page = read(
      paragraph("Freezes are agreed in the team. Version 1.4.0 may 2 teams at once affect."),
      paragraph("Plan: https://example.com/2027-01-05/plan"),
      paragraph("2027-01-21 to 2027-01-28: Winter sale"),
    );

    expect(page).toEqual({ page: PAGE, windows: [WINTER], problems: [] });
  });

  it.each([
    "24 Dec 2026 to 2 Jan 2027: holidays",
    "Dec 24 to Jan 2",
    "December 24th, 2026 until January 2nd, 2027",
    "the 24th of December to the 2nd of January",
    "12/24/2026 - 01/02/2027",
    "24.12.2026 to 02.01.2027",
    "24-12-2026 to 02-01-2027",
    "2026/12/24 to 2027/01/02",
    "1 May to 3 May",
  ])("reports a date in another form instead of guessing: %s", (line) => {
    const page = read(paragraph("2027-01-21 to 2027-01-28: Winter sale"), paragraph(line));

    expect(page.windows).toEqual([WINTER]);
    expect(page.problems).toEqual([
      `"${line}" has a date ShipGate does not read. Write dates as year-month-day, ${EXAMPLE}.`,
    ]);
  });

  it.each([
    ["without any window", { type: "doc", content: [paragraph("Vom 24. Dezember an.")] }],
    ["without a document", null],
  ])("reports a page %s, because its label promises one", (_case, body) => {
    expect(readFreezePage({ ...PAGE, body })).toEqual({
      page: PAGE,
      windows: [],
      problems: [
        `No freeze window was found on it. Write each one with its first and last day, ${EXAMPLE}, ` +
          "or take the label release-freeze off the page.",
      ],
    });
  });

  it("reports a single date", () => {
    const page = read(block("table", tableRow("2026-12-24", "Winter sale")));

    expect(page.windows).toEqual([]);
    expect(page.problems).toEqual([
      `"2026-12-24 Winter sale" has one date. Write the first and the last day, ${EXAMPLE}.`,
    ]);
  });

  it("reports three dates", () => {
    expect(read(paragraph("2027-01-01, 2027-01-02, 2027-01-03")).problems).toEqual([
      `"2027-01-01, 2027-01-02, 2027-01-03" has 3 dates. Give each window its own table row, list item or paragraph, with its first and last day, ${EXAMPLE}.`,
    ]);
  });

  it("reports a date that does not exist", () => {
    const page = read(paragraph("2026-02-28 to 2026-02-31"));

    expect(page.windows).toEqual([]);
    expect(page.problems).toEqual([
      `"2026-02-28 to 2026-02-31" holds 2026-02-31, which is not a date. Write the first and the last day as dates that exist, ${EXAMPLE}.`,
    ]);
  });

  it("reports dates in the wrong order", () => {
    expect(read(paragraph("2027-01-28 to 2027-01-21")).problems).toEqual([
      `"2027-01-28 to 2027-01-21" ends before it starts. Write the earlier day first, ${EXAMPLE}.`,
    ]);
  });

  it.each([
    ["a heading", block("heading", text("Freeze 2027-01-21 to 2027-01-28"))],
    ["a code block", block("codeBlock", text("Freeze 2027-01-21 to 2027-01-28"))],
    [
      "the title of an expand",
      { type: "expand", attrs: { title: "Freeze 2027-01-21 to 2027-01-28" } },
    ],
  ])("reports dates in %s", (_place, node) => {
    const page = read(node);

    expect(page.windows).toEqual([]);
    expect(page.problems).toEqual([
      '"Freeze 2027-01-21 to 2027-01-28" is not in a place ShipGate reads windows from. ' +
        "Put the window in a table row, a list item or a paragraph.",
    ]);
  });

  it("cuts a long quote at 80 characters", () => {
    const [problem = ""] = read(paragraph(`2027-01-21 ${"a".repeat(100)}`)).problems;

    expect(problem.startsWith(`"2027-01-21 ${"a".repeat(69)}..." has one date.`)).toBe(true);
  });
});
