# Options

`page(options)` takes the steps to run on the page `Bun.build` writes;
each is off until an option asks for it.

```ts
// build.ts
import { page } from "bun-plugin-page";

await Bun.build({
  entrypoints: ["index.html"],
  outdir: "dist",
  splitting: true,
  plugins: [page({ inlineCss: true, prefetch: ["src/editor.ts"] })],
});
```

| Option      | Does                                                                          | Default                     |
| :---------- | :---------------------------------------------------------------------------- | :-------------------------- |
| `html`      | the page to finish, by its entry point                                        | the build's first HTML page |
| `inlineCss` | puts the page's stylesheets in one `<style>`, and deletes the CSS files       | off                         |
| `preload`   | modules whose lazy chunks get a low-priority `modulepreload`                  | none                        |
| `prefetch`  | modules whose lazy chunks are prefetched after hydration                      | none                        |
| `prerender` | markup for `<head>` and the start of `<body>`, or a function that renders it  | none                        |
| `minify`    | drops the page's comments and collapses its whitespace, last                  | off                         |
| `routes`    | each route's module, so the page preloads the chunks of the route it opens at | none                        |

Modules are named as the build sees them,
from its `root`: `"src/Tabs.svelte"`.
The plugin turns the build's `metafile` on, which it reads,
and does nothing for a failed build or one without `outdir`.

## `inlineCss`

Bun puts the CSS of every chunk a page can reach, lazy ones included,
into the stylesheet the page links, and also writes a copy for each
chunk that nothing links.
`inlineCss` replaces the page's stylesheet links with one `<style>`,
then deletes the stylesheets no page links any more,
from `dist/` and from the build's `outputs`.
Another page's stylesheets stay.

`transform` gets the CSS first, by output path, and returns it, changed:
a pruner goes there.

## `preload` and `prefetch`

A chunk the page loads with a static import already has
Bun's `modulepreload`.
For a lazy chunk, `preload` adds one at low priority,
for what the UI reaches right after hydration,
and `prefetch` adds a small script that prefetches the chunk at the
first idle moment after hydration.
A prefetch link in the HTML would start at once,
and take bandwidth from the first render.

The script waits for a `hydrated` performance mark,
or for `load` if the page never sets one:

```ts
// src/main.ts
hydrate(App, { target });
performance.mark("hydrated");
```

The script is inline, so a Content-Security-Policy needs to allow it,
by hash or nonce.
Hrefs are relative to the page, as Bun's own are,
or under the build's `publicPath` when it sets one.

## `prerender`

`prerender` takes `{ head, body }`, or a function returning it,
which runs once the build is done.
`head` goes before `</head>`, and `body` right after the `<body>` tag,
whatever its attributes.

## `routes`

A single-page app's router loads each page with a dynamic `import()`,
so a cold load of a deep link waits on the entry, then the router,
then the page's chunk, then its imports, one after another.
`routes` maps each path to the module the router imports for it:

```ts
page({
  routes: {
    entries: () => ({ "/": "src/Home.svelte", "/about": "src/About.svelte" }),
    shell: ["src/App.svelte"],
    preloadShell: true,
    exclude: (path) => path.startsWith("/framed/"),
  },
});
```

The page gets a small script and a manifest of each route's chunks,
minus what the page and `shell` load anyway;
it reads `location.pathname` and adds a `modulepreload` for each chunk
of that route as the page parses.
The script goes before the page's first stylesheet,
since an inline script waits for every stylesheet above it.

`shell` names the modules every route loads first.
When the page imports them statically,
their chunks load anyway and are left out.
When its entry imports the shell with `import()`,
as a router app's does, `preloadShell: true` preloads the shell's chunks
too, listed once, on every route `exclude` doesn't skip:
otherwise they wait for the entry, then the shell, then their imports.
`exclude` matters for a page that loads without the shell,
such as an example framed in an `<iframe>`.
The manifest is in the page, since fetching it would cost the round trip
it saves.
A trailing slash matches the path without it.
A route's links resolve as Bun's own do,
so an app served at nested paths sets the build's `publicPath`.
A module no chunk comes from fails with `PG_UNKNOWN_ENTRY`.

## `minify`

`Bun.build({ minify: true })` minifies the scripts
and styles it bundles, not the page around them,
whose comments ship to every visitor.
`minify` drops them and collapses each run of whitespace to one space,
after `inlineCss`, `prerender` and the hints.
It never removes a space outright, since one between two inline
elements renders.
`<script>`, `<style>`, `<pre>` and `<textarea>` stay as written,
and so does a comment starting `<!--!`, for one that must ship,
such as a license.
Comments in the markup `prerender` returns stay too:
Svelte, React and Vue mark what `hydrate` walks with comments,
such as `<!--[-->` and `<!--]-->`, and without them a framework throws
the prerendered page away and mounts it again.

## Errors

Every error is a `PageError`, with a `code`,
and rejects the `Bun.build` call:

| Code               | When                                                                 |
| :----------------- | :------------------------------------------------------------------- |
| `PG_NO_PAGE`       | the build wrote no HTML page, or none for `html`                     |
| `PG_UNKNOWN_ENTRY` | a `preload`, `prefetch` or `routes` module has no chunk in the build |

## Not supported

- A build held in memory, without `outdir`: there's no page on disk.
- `Bun.plugin()` at runtime: there's no page to finish.

## Related

- [svelte-bun](https://github.com/metonym/svelte-bun): compiles Svelte
  for the same `Bun.build`
