const WORD = /[\p{L}\p{M}\p{N}_]/u;
/** These belong to a token only between two word characters, as in 1.4.0-rc1. */
const JOINER = /[.+-]/u;
/** People write "v1.4.0" and "1.4.0" for one version, so this letter never decides. */
const LEADING_V = /^v(?=\d)/iu;
const PATTERN_SYNTAX = /[\\^$.*+?()[\]{}|]/gu;

export function isSameVersionName(a: string, b: string): boolean {
  return simplify(a) === simplify(b);
}

function simplify(versionName: string): string {
  return versionName.trim().replace(LEADING_V, "").toLowerCase();
}

/** Whether the title holds the name as a whole token, so that "1.4.0" is not found in "11.4.0". */
export function namesVersion(title: string, versionName: string): boolean {
  const name = versionName.trim().replace(LEADING_V, "");
  if (name === "") {
    return false;
  }
  // A lookahead finds overlapping places too, so a rejected one cannot hide the next.
  const pattern = new RegExp(`(?=(${name.replace(PATTERN_SYNTAX, "\\$&")}))`, "giu");
  return [...title.matchAll(pattern)].some(({ index, 1: found = "" }) => {
    const start = LEADING_V.test(title.slice(index - 1)) && /^\d/u.test(name) ? index - 1 : index;
    return !splitsToken(title, start) && !splitsToken(title, index + found.length);
  });
}

function splitsToken(text: string, at: number): boolean {
  return isInToken(text, at - 1) && isInToken(text, at);
}

function isInToken(text: string, at: number): boolean {
  const character = text.charAt(at);
  return (
    WORD.test(character) ||
    (JOINER.test(character) && WORD.test(text.charAt(at - 1)) && WORD.test(text.charAt(at + 1)))
  );
}
