// The page minified as text: comments dropped and runs of whitespace
// collapsed to one space. Never to nothing, since a space between two
// inline elements renders, and "<a>x</a> <a>y</a>" must keep it. What's
// inside <script>, <style>, <pre> and <textarea> is left as written: Bun
// has minified the scripts and styles it bundled, and whitespace in the
// others is content.

// One pattern for all, so whichever opens first holds the others: a
// comment can name a `<style>`, and a script can hold a `<!--`.
const TOKEN =
  /<!--[\s\S]*?-->|<(script|style|pre|textarea)\b[\s\S]*?<\/\1\s*>|\s+/gi;
// A comment that starts `<!--!` ships, as a license must.
const DROPPED = /^<!--(?!!)/;
const SPACE = /\s+/g;

export function dropComments(html: string): string {
  return html.replace(TOKEN, (token) => (DROPPED.test(token) ? "" : token));
}

export function collapseSpace(html: string): string {
  return html
    .replace(TOKEN, (token, kept: string | undefined) =>
      kept === undefined ? token.replace(SPACE, " ") : token,
    )
    .trim();
}

export function minifyHtml(html: string): string {
  return collapseSpace(dropComments(html));
}
