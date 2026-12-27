// How the catalog tells a tenant-branded entry from a SaaS one, and the class names a branded
// entry's own markup (its story wrappers) must never use (TD78 Story 10).

// A branded entry catalogues a file of the branded trees: the shared branded primitives, the hotsite
// shell and the `*HotsiteView` pickers. Derived from `codePaths`, never listed by hand.
export function isBrandedCodePath(path: string): boolean {
  return /components\/hotsite\/|shells\/hotsite\/|HotsiteView/.test(path);
}

// A utility class that resolves a dashboard token (`app/globals.css`): `bg-primary`, `text-muted-foreground`,
// `border-border`, `bg-tone-blue-tint`, `font-sans`... The hotsite is drawn by `--ba-*` and never reads
// one (`docs/ENGINEERING_RULES_FRONTEND.md` § The `--ba-*` exception).
export const SAAS_TOKEN_CLASS =
  /(?<![\w-])(?:(?:bg|text|border|ring|divide|fill|stroke|placeholder|outline|from|to|via|shadow|caret|accent)-(?:background|foreground|card|popover|primary|secondary|muted|accent|destructive|border|input|ring|subtle|surface-app|surface-panel|sidebar|success|tone-[a-z]+-(?:tint|ink|wash|edge))(?:-foreground|-strong|-tint|-border|-text)?|font-sans)(?![\w-])/;

// A catalogued component of the branded trees: it has a generated-HTML folder (a foundation entry,
// which has none, may still list a hotsite file among the sources it scans).
export function isBrandedEntry(entry: {
  readonly htmlEquivalent?: string;
  readonly codePaths: readonly string[];
}): boolean {
  return entry.htmlEquivalent !== undefined && entry.codePaths.some(isBrandedCodePath);
}
