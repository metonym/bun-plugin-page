/** What to fix: the plugin's options, or, for `other`, bun-plugin-page. */
export type PageErrorKind = "options" | "other";

/** Which failure it is; a code never changes meaning. */
export type PageErrorCode =
  /** The build wrote no HTML page, or none for the `html` option's entry. */
  | "PG_NO_PAGE"
  /** A `preload` or `prefetch` entry names no chunk of the build. */
  | "PG_UNKNOWN_ENTRY"
  /** A bug in bun-plugin-page. */
  | "PG_INTERNAL";

const KINDS: Record<PageErrorCode, PageErrorKind> = {
  PG_NO_PAGE: "options",
  PG_UNKNOWN_ENTRY: "options",
  PG_INTERNAL: "other",
};

/** An error bun-plugin-page throws, with a stable `code`. */
export class PageError extends Error {
  readonly code: PageErrorCode;
  readonly kind: PageErrorKind;
  constructor(code: PageErrorCode, message: string) {
    super(message);
    this.name = "PageError";
    this.code = code;
    this.kind = KINDS[code];
  }
}
