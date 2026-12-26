import { rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import type { BuildOutput, BunPlugin } from "bun";

import { mapLimit } from "./bounded.ts";
import { type Build, readBuild } from "./build.ts";
import { PageError } from "./errors.ts";
import { lazyChunkTags, type Routes, routeTags } from "./hints.ts";
import { collapseSpace, dropComments } from "./minify.ts";

// Stylesheets read or deleted at once, so a build with hundreds never
// opens them all together.
const FILES_AT_ONCE = 32;

export type Rendered = { head?: string; body?: string };

export type PageOptions = {
  /**
   * The page to finish, by its entry point, as `"index.html"`.
   * @default the build's first HTML page
   */
  html?: string;
  /**
   * Whether to put the page's stylesheets in one `<style>` and delete the
   * files; `transform` gets their CSS first, by output path, as a
   * pruner needs.
   * @default false
   */
  inlineCss?:
    | boolean
    | {
        transform?: (
          css: Readonly<Record<string, string>>,
          result: BuildOutput,
        ) => Record<string, string> | Promise<Record<string, string>>;
      };
  /**
   * Modules whose lazy chunks the UI reaches right after hydration, as
   * `"src/Tab.svelte"`: preloaded with the page, at low priority.
   */
  preload?: readonly string[];
  /**
   * Modules whose lazy chunks only later use needs: prefetched at the first
   * idle moment after the page's `hydrated` performance mark, or after
   * `load` if it never sets one.
   */
  prefetch?: readonly string[];
  /**
   * Prerendered markup, or a function that renders it once the build
   * is done.
   */
  prerender?: Rendered | (() => Rendered | Promise<Rendered>);
  /**
   * The routes of a single-page app, each with the module its router
   * imports for it: the page preloads the chunks of the route it opens
   * at, minus what the page and `shell` load anyway. `entries` can be a
   * function, run once the build is done.
   */
  routes?: Omit<Routes, "entries"> & {
    entries:
      | Readonly<Record<string, string>>
      | (() =>
          | Readonly<Record<string, string>>
          | Promise<Readonly<Record<string, string>>>);
  };
  /**
   * Whether to drop the page's comments and collapse its whitespace, last,
   * after the other steps; `<script>`, `<style>`, `<pre>` and `<textarea>`
   * stay as written, and a comment starting `<!--!` stays. Comments in
   * the `prerender` markup stay too: they're a framework's
   * hydration markers.
   * @default false
   */
  minify?: boolean;
};

const LINK = /<link\b[^>]*>/g;
const STYLESHEET = /\brel=["']?stylesheet\b/;
const HREF = /\bhref=["']?([^"'\s>]+)/;
const BODY = /<body\b[^>]*>/;

function stylesheetLinks(html: string): { tag: string; href: string }[] {
  return [...html.matchAll(LINK)].flatMap(([tag]) => {
    const href = HREF.exec(tag)?.[1];
    return STYLESHEET.test(tag) && href !== undefined ? [{ tag, href }] : [];
  });
}

function outputOf(
  build: Build,
  page: string,
  href: string,
  publicPath: string | undefined,
): string | undefined {
  const path =
    publicPath !== undefined && href.startsWith(publicPath)
      ? href.slice(publicPath.length)
      : join(dirname(page), href);
  return build.outputs.has(path) ? path : undefined;
}

async function inline(
  build: Build,
  result: BuildOutput,
  page: string,
  html: string,
  options: PageOptions["inlineCss"],
  publicPath: string | undefined,
): Promise<string> {
  const links = stylesheetLinks(html).flatMap((link) => {
    const output = outputOf(build, page, link.href, publicPath);
    return output === undefined ? [] : [{ ...link, output }];
  });
  if (links.length === 0) return html;
  const read = await mapLimit(
    links,
    FILES_AT_ONCE,
    async ({ output }) =>
      [output, await Bun.file(build.file(output)).text()] as const,
  );
  const transform = typeof options === "object" ? options.transform : undefined;
  const css = transform
    ? await transform(Object.fromEntries(read), result)
    : Object.fromEntries(read);
  const style = `<style>${links.map(({ output }) => css[output] ?? "").join("\n")}</style>`;
  const [first, ...rest] = links;
  let finished = html.replace(first?.tag ?? "", () => style);
  for (const { tag } of rest) finished = finished.replace(tag, "");
  return finished;
}

// Bun also writes a copy of each lazy chunk's CSS, which no page links,
// since it already merged that CSS into the page's sheet.
async function deleteUnlinkedSheets(
  build: Build,
  result: BuildOutput,
  publicPath: string | undefined,
): Promise<void> {
  const linked = new Set<string>();
  for (const page of build.outputs.keys()) {
    if (!page.endsWith(".html")) continue;
    const html = await Bun.file(build.file(page)).text();
    for (const { href } of stylesheetLinks(html)) {
      const output = outputOf(build, page, href, publicPath);
      if (output !== undefined) linked.add(output);
    }
  }
  const unlinked = [...build.outputs.keys()].filter(
    (path) => path.endsWith(".css") && !linked.has(path),
  );
  await mapLimit(unlinked, FILES_AT_ONCE, (path) => rm(build.file(path)));
  const gone = new Set(unlinked.map((path) => build.file(path)));
  // So the caller, and any plugin after this one, see only what's on disk.
  for (let i = result.outputs.length - 1; i >= 0; i--) {
    const output = result.outputs[i];
    if (output && gone.has(resolve(output.path))) result.outputs.splice(i, 1);
  }
}

async function finish(
  result: BuildOutput,
  outdir: string,
  publicPath: string | undefined,
  root: string | undefined,
  options: PageOptions,
): Promise<void> {
  const build = readBuild(result, outdir, publicPath, root);
  const wanted =
    options.html === undefined ? undefined : build.named(options.html);
  const found = [...build.outputs].find(
    ([path, output]) =>
      path.endsWith(".html") &&
      (wanted === undefined || build.entryOf(output) === wanted),
  );
  if (!found) {
    throw new PageError(
      "PG_NO_PAGE",
      wanted === undefined
        ? "bun-plugin-page: the build wrote no HTML page: give Bun.build an .html entry point"
        : `bun-plugin-page: no page comes from ${options.html ?? ""}: name an .html entry point of the build`,
    );
  }
  const [page, output] = found;
  let html = await Bun.file(build.file(page)).text();
  if (options.inlineCss) {
    html = await inline(
      build,
      result,
      page,
      html,
      options.inlineCss,
      publicPath,
    );
  }
  const rendered =
    typeof options.prerender === "function"
      ? await options.prerender()
      : options.prerender;
  const tags = lazyChunkTags(
    build,
    page,
    build.entryOf(output),
    options.preload ?? [],
    options.prefetch ?? [],
  );
  const routing = options.routes
    ? routeTags(build, page, build.entryOf(output), {
        ...options.routes,
        entries:
          typeof options.routes.entries === "function"
            ? await options.routes.entries()
            : options.routes.entries,
      })
    : "";
  // The page's comments go before the prerendered markup comes in: a
  // framework's hydration markers are comments, such as Svelte's <!--[-->
  // and React's <!--$-->, and hydrate walks them.
  if (options.minify) html = dropComments(html);
  // Functions, since a string's `$&` and the like stand for the match.
  html = html.replace(
    "</head>",
    (end) => `${rendered?.head ?? ""}${tags.head}${end}`,
  );
  html = beforeBlocking(html, routing);
  if (rendered?.body) {
    html = html.replace(BODY, (tag) => `${tag}${rendered.body ?? ""}`);
  }
  html = html.replace("</body>", (end) => `${tags.body}${end}`);
  if (options.minify) html = collapseSpace(html);
  await Bun.write(build.file(page), html);
  if (options.inlineCss) await deleteUnlinkedSheets(build, result, publicPath);
}

// A classic inline script waits for every stylesheet above it, so the
// routes script goes before the head's first stylesheet, style or script,
// and its preloads start as the page parses.
const BLOCKING =
  /<link\b[^>]*\brel=["']?stylesheet\b[^>]*>|<style\b|<script\b/i;
const COMMENT = /<!--[\s\S]*?-->/g;

function beforeBlocking(html: string, tag: string): string {
  if (tag === "") return html;
  const head = html.search(/<head\b[^>]*>/i);
  const end = html.indexOf("</head>");
  if (head === -1 || end === -1)
    return html.replace("</head>", (close) => `${tag}${close}`);
  // At the same offsets, so a tag in a comment isn't found.
  const uncommented = html
    .slice(head, end)
    .replace(COMMENT, (comment) => " ".repeat(comment.length));
  const found = BLOCKING.exec(uncommented);
  const at = found ? head + found.index : end;
  return `${html.slice(0, at)}${tag}${html.slice(at)}`;
}
/**
 * Finishes the HTML page `Bun.build` writes, once it's on disk: inlines
 * its CSS, adds hints for the chunks it loads later, and puts prerendered
 * markup in it.
 */
export function page(options: PageOptions = {}): BunPlugin {
  return {
    name: "bun-plugin-page",
    setup(build) {
      // compat: Bun.plugin() at runtime has no config, though the type says
      // it does; there's no page to finish there.
      const config:
        | {
            metafile?: boolean | string;
            outdir?: string;
            publicPath?: string;
            root?: string;
          }
        | undefined = build.config;
      if (!config) return;
      config.metafile = true;
      const { outdir, publicPath, root } = config;
      build.onEnd(async (result) => {
        // A failed build, or one held in memory, has no page on disk.
        if (!result.success || outdir === undefined) return;
        await finish(result, resolve(outdir), publicPath, root, options);
      });
    },
  };
}

export type { PageErrorCode, PageErrorKind } from "./errors.ts";
export { PageError } from "./errors.ts";
