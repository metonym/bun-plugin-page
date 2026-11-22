import { realpathSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import type { BuildOutput } from "bun";

import { workingDirectory } from "./env.ts";
import { PageError } from "./errors.ts";

type Metafile = Exclude<BuildOutput["metafile"], string | undefined>;
type Output = Metafile["outputs"][string];

const DOT_SLASH = /^\.\//;

export function withoutDotSlash(path: string): string {
  return path.replace(DOT_SLASH, "");
}

// The build as the plugin reads it: each output by its path relative to
// outdir, the module it comes from, and how a page links to one.
export type Build = {
  outdir: string;
  outputs: ReadonlyMap<string, Output>;
  file: (output: string) => string;
  href: (output: string, page: string) => string;
  // The metafile names entry points from the working directory; the
  // options name them from the build's root.
  entryOf: (output: Output) => string | undefined;
  named: (module: string) => string;
};

export function readBuild(
  result: BuildOutput,
  outdir: string,
  publicPath: string | undefined,
  root: string | undefined,
): Build {
  const { metafile } = result;
  if (metafile === undefined || typeof metafile === "string") {
    throw new PageError(
      "PG_INTERNAL",
      "bun-plugin-page: the build has no metafile, though the plugin turns it on",
    );
  }
  const outputs = new Map(
    Object.entries(metafile.outputs).map(([path, output]) => [
      withoutDotSlash(path),
      output,
    ]),
  );
  const file = (output: string) => join(outdir, output);
  // As Bun's own links are: relative to the page, unless the build sets a
  // publicPath.
  const href = (output: string, page: string) =>
    publicPath === undefined
      ? `./${relative(dirname(file(page)), file(output))}`
      : `${publicPath}${output}`;
  const cwd = workingDirectory();
  const entryOf = (output: Output) =>
    output.entryPoint === undefined
      ? undefined
      : resolve(cwd, output.entryPoint);
  // Through symlinks, as the metafile's paths are: /var is /private/var
  // on macOS.
  const base = realpathSync(root ?? cwd);
  const named = (module: string) => resolve(base, module);
  return { outdir, outputs, file, href, entryOf, named };
}
