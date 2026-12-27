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
const UTILITY_PREFIXES = [
  'bg',
  'text',
  'border',
  'ring',
  'divide',
  'fill',
  'stroke',
  'placeholder',
  'outline',
  'from',
  'to',
  'via',
  'shadow',
  'caret',
  'accent',
].join('|');
const TOKEN_ROLES = [
  'background',
  'foreground',
  'card',
  'popover',
  'primary',
  'secondary',
  'muted',
  'accent',
  'destructive',
  'border',
  'input',
  'ring',
  'subtle',
  'surface-app',
  'surface-panel',
  'sidebar',
  'success',
  'tone-[a-z]+-(?:tint|ink|wash|edge)',
].join('|');
export const SAAS_TOKEN_CLASS = new RegExp(
  String.raw`(?<![\w-])(?:(?:${UTILITY_PREFIXES})-(?:${TOKEN_ROLES})(?:-foreground|-strong|-tint|-border|-text)?|font-sans)(?![\w-])`,
);

// A catalogued component of the branded trees: it has a generated-HTML folder (a foundation entry,
// which has none, may still list a hotsite file among the sources it scans).
export function isBrandedEntry(entry: {
  readonly htmlEquivalent?: string;
  readonly codePaths: readonly string[];
}): boolean {
  return entry.htmlEquivalent !== undefined && entry.codePaths.some(isBrandedCodePath);
}

// A utility class that reads Tailwind's own colour palette (`text-white`, `bg-amber-50`, `bg-black/50`).
// A hotsite component fixes a colour by writing it out (`text-[oklch(100%_0_0)]`), never by reaching
// into the engine's palette, so a palette change cannot recolour a tenant's page. The browser sweep
// cannot see this for a colour with an opacity modifier (the browser mixes it, and the mixed value no
// longer carries the sentinel), so the sources are scanned.
const PALETTE_FAMILIES = [
  'red',
  'amber',
  'orange',
  'yellow',
  'green',
  'blue',
  'sky',
  'gray',
  'slate',
  'zinc',
  'neutral',
  'stone',
  'emerald',
  'teal',
  'cyan',
  'indigo',
  'violet',
  'purple',
  'fuchsia',
  'pink',
  'rose',
  'lime',
].join('|');
export const ENGINE_PALETTE_CLASS = new RegExp(
  String.raw`(?<![\w-])(?:[a-z-]+:)*(?:${UTILITY_PREFIXES}|decoration)-(?:white|black|(?:${PALETTE_FAMILIES})-\d{2,3})(?:/\d+)?(?![\w-])`,
);

// The code files of a branded entry that only the tenant-branded hotsite draws: the dashboard look of a
// file shared with the dashboard (`SlotPickerView`) legitimately uses the palette.
export function isHotsiteOnlyFile(path: string): boolean {
  return (
    path.includes('shells/hotsite/') ||
    path.includes('shared/components/hotsite/') ||
    path.endsWith('HotsiteView.tsx')
  );
}
