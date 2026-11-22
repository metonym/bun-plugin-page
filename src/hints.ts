import type { Build } from "./build.ts";
import { withoutDotSlash } from "./build.ts";
import { PageError } from "./errors.ts";

// Every chunk `from` loads before it runs, itself included.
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
  option: "preload" | "prefetch",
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

// Tags for the lazy chunks the page doesn't load itself: modulepreload
// links at low priority for `preload`'s, and a script that prefetches
// `prefetch`'s once the page hydrates. A prefetch link in the HTML would
// start at once and take bandwidth from the first render.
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
