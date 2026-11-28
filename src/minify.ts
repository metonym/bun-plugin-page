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

// Each pass sets the kept blocks aside, so neither touches their insides.
function outsideKept(html: string, pass: (text: string) => string): string {
  const kept: string[] = [];
  const marked = html.replace(KEPT, (block) => {
    kept.push(block);
    return `\u0000${kept.length - 1}\u0000`;
  });
  return pass(marked).replace(
    PLACEHOLDER,
    (_, i: string) => kept[Number(i)] ?? "",
  );
}

export function dropComments(html: string): string {
  return outsideKept(html, (text) => text.replace(COMMENT, ""));
}

export function collapseSpace(html: string): string {
  return outsideKept(html, (text) => text.replace(SPACE, " ").trim());
}

export function minifyHtml(html: string): string {
  return collapseSpace(dropComments(html));
}
