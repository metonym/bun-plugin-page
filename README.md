# bun-plugin-page

Finish the page Bun.build writes for its first load.

bun-plugin-page runs once `Bun.build` has written your page,
and finishes it for a fast first load: it inlines the page's CSS,
hints the lazy chunks the page loads later,
and puts prerendered markup in it.
It has no dependencies and works with any framework.
When a preload or prefetch names a module the build has no chunk for,
the build fails and says which one.

Measured on sveld's playground, a Svelte app with Carbon and lazy tabs:

| `dist/index.html`                       | `Bun.build` | with `page()` |
| :-------------------------------------- | ----------: | ------------: |
| stylesheets the first paint waits for   |           1 |             0 |
| CSS files written                       |           2 |             0 |
| CSS in the page, after Carbon's prune   |         0 B |      90,046 B |
| low-priority preloads for the lazy tabs |           0 |             2 |
| prefetch of the parser after hydration  |          no |           yes |

## Quick start

```sh
bun add -d bun-plugin-page
```

```ts
// build.ts
import { page } from "bun-plugin-page";

await Bun.build({
  entrypoints: ["index.html"],
  outdir: "dist",
  splitting: true,
  minify: true,
  plugins: [
    page({
      inlineCss: true,
      preload: ["src/tab.ts"],
      prefetch: ["src/editor.ts"],
    }),
  ],
});
```

```sh
bun build.ts
```

Put it after the plugins that compile your code: it works in `onEnd`,
once the files are on disk, and `onEnd` runs in plugin order.

## From code

With a CSS pruner, carbon-preprocess-svelte's,
as sveld's playground builds:

```ts
import { page } from "bun-plugin-page";
// build.ts
import { optimizeCarbonBun } from "carbon-preprocess-svelte";
import { svelte } from "svelte-bun";

const carbon = optimizeCarbonBun();
await Bun.build({
  entrypoints: ["index.html"],
  outdir: "dist",
  splitting: true,
  minify: true,
  plugins: [
    carbon,
    svelte({ production: true, load: (path) => carbon.load(path) }),
    page({
      inlineCss: {
        transform: (css, result) => carbon.pruneCss({ ...css }, result),
      },
      preload: ["src/TabJson.svelte", "src/TabMarkdown.svelte"],
      prefetch: ["src/parser.ts"],
    }),
  ],
});
```

`prerender` puts server-rendered markup in the page
too
([Options](https://github.com/metonym/bun-plugin-page/blob/master/docs/options.md#prerender)).

## Docs

- [Options](https://github.com/metonym/bun-plugin-page/blob/master/docs/options.md):
  every option, what it writes, and its errors

These docs ship in the package, at `node_modules/bun-plugin-page/docs/`.
