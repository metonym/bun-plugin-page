import type { Build } from "./build.ts";
import { withoutDotSlash } from "./build.ts";
import { PageError } from "./errors.ts";

function staticImports(build: Build, from: string, into: Set<string>): void {
  if (into.has(from)) return;
  into.add(from);
  for (const imported of build.outputs.get(from)?.imports ?? []) {
    if (imported.kind === "import-statement") {
      staticImports(build, withoutDotSlash(imported.path), into);
    }
  }
}

function chunksOf(
  build: Build,
  entries: readonly string[],
  option: "preload" | "prefetch" | "routes",
): Set<string> {
  const wanted = new Map(entries.map((entry) => [build.named(entry), entry]));
  const named = new Set<string>();
  const found = new Set<string>();
  for (const [path, output] of build.outputs) {
    const entry = build.entryOf(output);
    if (!path.endsWith(".js") || entry === undefined || !wanted.has(entry)) {
      continue;
    }
    named.add(entry);
    staticImports(build, path, found);
  }
  const unknown = [...wanted]
    .filter(([entry]) => !named.has(entry))
    .map(([, given]) => given);
  if (unknown.length) {
    throw new PageError(
      "PG_UNKNOWN_ENTRY",
      `bun-plugin-page: ${option} names ${unknown.join(", ")}, which no chunk of the build comes from: give the module's path as the build sees it, as "src/Tab.svelte"`,
    );
  }
  return found;
}

const PREFETCH_SCRIPT = (hrefs: readonly string[]) =>
  `<script>(()=>{let done=false;const go=()=>{if(done)return;done=true;(window.requestIdleCallback||setTimeout)(()=>{for(const href of ${JSON.stringify(hrefs)}){const link=document.createElement("link");link.rel="prefetch";link.as="script";link.crossOrigin="";link.href=href;document.head.append(link)}})};new PerformanceObserver((list,observer)=>{if(list.getEntriesByName("hydrated").length){observer.disconnect();go()}}).observe({type:"mark",buffered:true});addEventListener("load",go)})()</script>`;

// Prefetching is a script that waits for hydration, since a prefetch link
// in the HTML would start at once and take bandwidth from the
// first render.
export function lazyChunkTags(
  build: Build,
  page: string,
  pageEntry: string | undefined,
  preload: readonly string[],
  prefetch: readonly string[],
): { head: string; body: string } {
  const loaded = new Set<string>();
  for (const [path, output] of build.outputs) {
    if (path.endsWith(".js") && build.entryOf(output) === pageEntry) {
      staticImports(build, path, loaded);
    }
  }
  const lazy = (chunks: Set<string>) =>
    [...chunks].filter((path) => !loaded.has(path)).sort();
  const soon = lazy(chunksOf(build, preload, "preload"));
  const later = lazy(chunksOf(build, prefetch, "prefetch")).filter(
    (path) => !soon.includes(path),
  );
  const head = soon
    .map(
      (path) =>
        `<link rel="modulepreload" crossorigin fetchpriority="low" href="${build.href(path, page)}">`,
    )
    .join("");
  const body = later.length
    ? PREFETCH_SCRIPT(later.map((path) => build.href(path, page)))
    : "";
  return { head, body };
}

export type Routes = {
  // A path the router serves → the module it imports for it.
  entries: Readonly<Record<string, string>>;
  // Modules every route loads first, beyond the page's own entry.
  shell?: readonly string[];
  // Preload the shell's chunks too, on every route not excluded, for a
  // page whose entry imports its shell lazily, as a router app's does.
  preloadShell?: boolean;
  exclude?: (path: string) => boolean;
};

// The script reads location.pathname and preloads that route's chunks as
// the page parses, the shell's first when the manifest lists them in `s`.
// The manifest is in the page, since fetching it would cost the round
// trip it saves; chunks shared between routes are listed once and named
// by index.
const ROUTES_SCRIPT = (manifest: string) =>
  `<script>(()=>{const m=${manifest};let p=location.pathname;if(p.length>1&&p.endsWith("/"))p=p.slice(0,-1);const r=m.r[p];if(!r)return;for(const i of (m.s||[]).concat(r)){const l=document.createElement("link");l.rel="modulepreload";l.crossOrigin="";l.href=m.h[i];document.head.append(l)}})()</script>`;

// Each route's static chunks, minus what the page and the shell load
// anyway, so a cold load of a route asks for its chunks at once instead
// of after the entry, the shell, and the route's own chunk in turn.
export function routeTags(
  build: Build,
  page: string,
  pageEntry: string | undefined,
  routes: Routes,
): string {
  const loaded = new Set<string>();
  for (const [path, output] of build.outputs) {
    if (path.endsWith(".js") && build.entryOf(output) === pageEntry) {
      staticImports(build, path, loaded);
    }
  }
  const shell = [...chunksOf(build, routes.shell ?? [], "routes")]
    .filter((chunk) => chunk.endsWith(".js") && !loaded.has(chunk))
    .sort();
  for (const chunk of shell) loaded.add(chunk);
  const hrefs: string[] = [];
  const index = new Map<string, number>();
  const indexOf = (chunk: string) => {
    const known = index.get(chunk);
    if (known !== undefined) return known;
    hrefs.push(build.href(chunk, page));
    index.set(chunk, hrefs.length - 1);
    return hrefs.length - 1;
  };
  const preloadShell = routes.preloadShell === true && shell.length > 0;
  const shellIndexes = preloadShell ? shell.map(indexOf) : [];
  const table: Record<string, number[]> = {};
  for (const [path, module] of Object.entries(routes.entries)) {
    if (routes.exclude?.(path)) continue;
    const chunks = [...chunksOf(build, [module], "routes")]
      .filter((chunk) => chunk.endsWith(".js") && !loaded.has(chunk))
      .sort();
    // A route with no chunks of its own still gets the shell's.
    if (chunks.length === 0 && !preloadShell) continue;
    table[path.length > 1 ? path.replace(/\/$/, "") : path] =
      chunks.map(indexOf);
  }
  if (Object.keys(table).length === 0) return "";
  // < escaped, so no route or path can end the script early.
  const manifest = JSON.stringify({
    h: hrefs,
    r: table,
    ...(preloadShell && { s: shellIndexes }),
  }).replace(/</g, "\\u003c");
  return ROUTES_SCRIPT(manifest);
}
