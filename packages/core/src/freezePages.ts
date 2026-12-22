import { flattenBlocks, readAdfText, readChildren, readNode, type AdfNode } from "./adf";
import type { FreezePage, FreezeWindow, PageReference, SitePage } from "./releaseReport";

/** A piece of a page that is judged on its own. */
interface Passage {
  readonly text: string;
  /** A table row, a list item or a paragraph. Dates anywhere else are reported. */
  readonly canHoldWindow: boolean;
}

interface Judgement {
  readonly window?: FreezeWindow;
  readonly problem?: string;
}

const LISTS: ReadonlySet<unknown> = new Set([
  "bulletList",
  "orderedList",
  "taskList",
  "decisionList",
]);

const DATE = /(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/gu;
const MONTH =
  "(?:[Jj]an(?:uary)?|[Ff]eb(?:ruary)?|[Mm]ar(?:ch)?|[Aa]pr(?:il)?|May|[Jj]une?|[Jj]uly?|[Aa]ug(?:ust)?|" +
  "[Ss]ep(?:t(?:ember)?)?|[Oo]ct(?:ober)?|[Nn]ov(?:ember)?|[Dd]ec(?:ember)?)";
/** Dates a reader would recognise. They are reported, not guessed: 02/03 is two different days. */
const OTHER_DATE = new RegExp(
  [
    String.raw`(?<!\d)\d{1,2}[./-]\d{1,2}[./-](?:19|20)\d{2}(?!\d)`,
    String.raw`(?<!\d)(?:19|20)\d{2}[./]\d{1,2}[./]\d{1,2}(?!\d)`,
    String.raw`(?<![\p{L}\p{N}])\d{1,2}(?:st|nd|rd|th|\.)?\s+(?:of\s+)?${MONTH}(?!\p{L})`,
    String.raw`(?<![\p{L}\p{N}])${MONTH}\.?\s+\d{1,2}(?!\d)`,
  ].join("|"),
  "u",
);
/** An address may hold a date that nobody meant as one. */
const ADDRESS = /https?:\/\/[^\s)\]]+/gu;
const EXAMPLE = "such as 2026-12-24 to 2027-01-02";
const MAX_QUOTE_LENGTH = 80;
/** The label says that the page declares freezes, so reading none of them is not the same as none. */
const NO_WINDOW =
  `No freeze window was found on it. Write each one with its first and last day, ${EXAMPLE}, ` +
  "or take the label release-freeze off the page.";

/** Stands where a date stood while the words around it are cleared away. */
const MARK = "\uE000";
const PAIR_WITH_AND = /\uE000[^\S\n]*and[^\S\n]+\uE000/giu;
const DATE_WITH_JOINING_WORDS =
  /(?:(?<![\p{L}\p{N}])(?:from|between|to|until|till|through)(?![\p{L}\p{N}])|[–—→>:;,|/~.-]|[^\S\n])*\uE000(?:(?<![\p{L}\p{N}])(?:to|until|till|through)(?![\p{L}\p{N}])|[–—→>:;,|/~-]|[^\S\n])*/giu;
const ONLY_JOINING_WORDS = /^(?:from|between|and|to|until|till|through|[–—→>:;,|/~.\s-])*$/iu;
const EMPTY_BRACKETS = /\(\s*\)|\[\s*\]/gu;
const LEADING_SEPARATORS = /^(?:[–—→>:;,|/~\s-]|\.(?=\s|$))+/u;
const TRAILING_SEPARATORS = /[–—→>:;,|/~.\s-]+$/u;

/** The freeze windows a page declares, and every date on it that could not be read as one. */
export function readFreezePage(page: SitePage): FreezePage {
  const reference: PageReference = { pageId: page.pageId, title: page.title };
  const root = readNode(page.body);
  const passages = root === null ? [] : [...listPassages(root), ...listExpandTitles(root)];
  const judgements = passages.map((passage) => judgePassage(passage, reference));
  const windows = judgements.flatMap(({ window }) => (window === undefined ? [] : [window]));
  const problems = judgements.flatMap(({ problem }) => (problem === undefined ? [] : [problem]));
  return {
    page: reference,
    windows,
    problems: windows.length + problems.length === 0 ? [NO_WINDOW] : problems,
  };
}

function listPassages(root: AdfNode): Passage[] {
  return flattenBlocks(root).flatMap((block) => {
    if (block.type === "table") {
      return readChildren(block).map((tableRow) => toPassage(tableRow, true));
    }
    if (LISTS.has(block.type)) {
      return listItemPassages(block);
    }
    return [toPassage(block, block.type === "paragraph")];
  });
}

/** An item without the lists nested in it: their entries are items of their own. */
function listItemPassages(list: AdfNode): Passage[] {
  return readChildren(list).flatMap((item) => {
    if (LISTS.has(item.type)) {
      return listItemPassages(item);
    }
    const children = readChildren(item);
    const own = children.filter((child) => !LISTS.has(child.type));
    const nested = children.filter((child) => LISTS.has(child.type));
    return [
      toPassage({ ...item, content: own }, true),
      ...nested.flatMap((child) => listItemPassages(child)),
    ];
  });
}

/** The title of an expand is not a block, so it is looked at separately. */
function listExpandTitles(node: AdfNode): Passage[] {
  const title = readNode(node.attrs)?.title;
  const isExpand = node.type === "expand" || node.type === "nestedExpand";
  const own = isExpand && typeof title === "string" ? [{ text: title, canHoldWindow: false }] : [];
  return [...own, ...readChildren(node).flatMap(listExpandTitles)];
}

function toPassage(node: AdfNode, canHoldWindow: boolean): Passage {
  return { text: readAdfText(node), canHoldWindow };
}

function judgePassage(passage: Passage, page: PageReference): Judgement {
  const text = passage.text.replace(ADDRESS, " ").replaceAll("`", "");
  const days = text.match(DATE) ?? [];
  const [firstDay, lastDay] = days;
  const report = (complaint: string): Judgement => ({
    problem: `"${quote(text)}" ${complaint}`,
  });
  if (firstDay === undefined) {
    return OTHER_DATE.test(text)
      ? report(`has a date ShipGate does not read. Write dates as year-month-day, ${EXAMPLE}.`)
      : {};
  }
  if (!passage.canHoldWindow) {
    return report(
      "is not in a place ShipGate reads windows from. " +
        "Put the window in a table row, a list item or a paragraph.",
    );
  }
  const unreal = days.find((day) => !isCalendarDay(day));
  if (unreal !== undefined) {
    return report(
      `holds ${unreal}, which is not a date. ` +
        `Write the first and the last day as dates that exist, ${EXAMPLE}.`,
    );
  }
  if (lastDay === undefined) {
    return report(`has one date. Write the first and the last day, ${EXAMPLE}.`);
  }
  if (days.length > 2) {
    return report(
      `has ${String(days.length)} dates. Give each window its own table row, list item or paragraph, ` +
        `with its first and last day, ${EXAMPLE}.`,
    );
  }
  if (firstDay > lastDay) {
    return report(`ends before it starts. Write the earlier day first, ${EXAMPLE}.`);
  }
  return { window: { page, firstDay, lastDay, reason: extractReason(text) } };
}

function isCalendarDay(day: string): boolean {
  const time = Date.parse(`${day}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(day);
}

/** What is left of a window's text once its dates and the words that join them are gone. */
function extractReason(text: string): string {
  return text
    .replace(DATE, MARK)
    .replace(PAIR_WITH_AND, `${MARK} ${MARK}`)
    .replace(DATE_WITH_JOINING_WORDS, " ")
    .replace(EMPTY_BRACKETS, " ")
    .split("\n")
    .filter((line) => !ONLY_JOINING_WORDS.test(line))
    .map((line) =>
      line
        .replace(/\s+/gu, " ")
        .trim()
        .replace(LEADING_SEPARATORS, "")
        .replace(TRAILING_SEPARATORS, ""),
    )
    .join(", ");
}

function quote(text: string): string {
  const characters = Array.from(text.replace(/\s+/gu, " ").trim());
  const head = characters.slice(0, MAX_QUOTE_LENGTH).join("");
  return characters.length > MAX_QUOTE_LENGTH ? `${head}...` : head;
}
