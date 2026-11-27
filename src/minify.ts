// The page minified as text: comments dropped and runs of whitespace
// collapsed to one space. Never to nothing, since a space between two
// inline elements renders, and "<a>x</a> <a>y</a>" must keep it. What's
// inside <script>, <style>, <pre> and <textarea> is left as written: Bun
// has minified the scripts and styles it bundled, and whitespace in the
// others is content.

const KEPT = /<(script|style|pre|textarea)\b[\s\S]*?<\/\1\s*>/gi;
// A comment that starts `<!--!` ships, as a license must.
const COMMENT = /<!--(?!!)[\s\S]*?-->/g;
const SPACE = /\s+/g;
// eslint-disable-next-line no-control-regex -- a placeholder no page contains
const PLACEHOLDER = /\u0000(\d+)\u0000/g;

export function minifyHtml(html: string): string {
  const kept: string[] = [];
  const marked = html.replace(KEPT, (block) => {
    kept.push(block);
    return `\u0000${kept.length - 1}\u0000`;
  });
  return marked
    .replace(COMMENT, "")
    .replace(SPACE, " ")
    .trim()
    .replace(PLACEHOLDER, (_, i: string) => kept[Number(i)] ?? "");
}
