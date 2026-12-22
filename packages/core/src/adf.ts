/** A node of the Atlassian Document Format, the JSON behind Jira and Confluence text. */
export type AdfNode = Record<string, unknown>;

/** What a text field holds, with links and code kept apart from the words. */
export interface AdfContent {
  readonly text: string;
  readonly links: readonly string[];
  readonly codeBlocks: readonly string[];
}

const CONTAINERS: ReadonlySet<unknown> = new Set([
  "layoutSection",
  "layoutColumn",
  "panel",
  "expand",
  "nestedExpand",
  "bodiedExtension",
  "blockquote",
]);

const INLINE: ReadonlySet<unknown> = new Set([
  "text",
  "hardBreak",
  "mention",
  "emoji",
  "date",
  "status",
  "inlineCard",
  "inlineExtension",
  "mediaInline",
  "placeholder",
]);

/** Inline nodes a reader sees as their own element, even with no space written around them. */
const CHIPS: ReadonlySet<unknown> = new Set(["date", "status", "inlineCard", "mention"]);

export function readNode(value: unknown): AdfNode | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as AdfNode)
    : null;
}

export function readChildren(node: AdfNode): AdfNode[] {
  return Array.isArray(node.content)
    ? node.content.map(readNode).filter((child) => child !== null)
    : [];
}

/** Blocks in reading order, with columns, panels and expands opened up. */
export function flattenBlocks(node: AdfNode): AdfNode[] {
  return readChildren(node).flatMap((child) =>
    CONTAINERS.has(child.type) ? flattenBlocks(child) : [child],
  );
}

/** Text as a reader sees it. Text marked as code keeps backticks around it. */
export function readAdfText(node: AdfNode): string {
  const attrs = readNode(node.attrs);
  switch (node.type) {
    case "text":
      return readMarks(node).some((mark) => mark.type === "code")
        ? `\`${readString(node.text)}\``
        : readString(node.text);
    case "hardBreak":
      return "\n";
    case "date":
      return formatDay(readString(attrs?.timestamp));
    case "status":
      return readString(attrs?.text);
    case "mention":
      return readString(attrs?.text).replace(/^@/u, "");
    case "inlineCard":
    case "blockCard":
    case "embedCard":
      return readString(attrs?.url);
    default:
      return joinChildren(node, readAdfText);
  }
}

export function readAdfContent(value: unknown): AdfContent {
  const links: string[] = [];
  const codeBlocks: string[] = [];

  const visit = (node: AdfNode): string => {
    if (node.type === "codeBlock") {
      codeBlocks.push(readAdfText(node));
      return "";
    }
    const targets = [
      readString(readNode(node.attrs)?.url),
      ...readMarks(node).map((mark) => readString(readNode(mark.attrs)?.href)),
    ];
    links.push(...targets.filter((target) => target !== ""));
    return readChildren(node).length === 0 ? readAdfText(node) : joinChildren(node, visit);
  };

  const root = readNode(value);
  return { text: root === null ? "" : visit(root).trim(), links, codeBlocks };
}

function joinChildren(node: AdfNode, read: (child: AdfNode) => string): string {
  const children = readChildren(node);
  const isLine = children.some((child) => INLINE.has(child.type));
  if (!isLine) {
    return children.map(read).join("\n");
  }
  return children.reduce((line, child, index) => {
    const part = read(child);
    const isBesideChip = CHIPS.has(child.type) || CHIPS.has(children[index - 1]?.type);
    // Without the space, two dates or a key and a status would fuse into one unreadable word.
    const wouldFuse = /[\p{L}\p{N}]$/u.test(line) && /^[\p{L}\p{N}]/u.test(part);
    return isBesideChip && wouldFuse ? `${line} ${part}` : line + part;
  }, "");
}

/** Confluence keeps a date as milliseconds at midnight UTC, written as a string. */
function formatDay(timestamp: string): string {
  const date = new Date(timestamp === "" ? Number.NaN : Number(timestamp));
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function readMarks(node: AdfNode): AdfNode[] {
  return Array.isArray(node.marks) ? node.marks.map(readNode).filter((mark) => mark !== null) : [];
}

function readString(value: unknown): string {
  return typeof value === "string" ? value : "";
}
