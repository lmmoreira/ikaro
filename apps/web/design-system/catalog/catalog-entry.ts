// The shape of one catalog entry (TD78 Story 6). Every component's `<name>.entry.ts` exports one,
// its stories file shows it, and `catalog-entry.spec.ts` fails an entry that leaves a field empty or
// points at a file that does not exist. The template and the accessibility checklist an entry
// reports against: docs/DESIGN_SYSTEM.md § 15. Catalog entries.

export interface CatalogA11yResult {
  /** One checklist item (docs/DESIGN_SYSTEM.md § 11. Accessibility) and what was observed. */
  readonly check: string;
  readonly result: string;
}

export interface CatalogEntry {
  /** The component's name as a reader looks for it, for example `Button`. */
  readonly name: string;
  /** What the component is for, in one sentence. */
  readonly intent: string;
  /** When to use it and when not to, one rule per item. */
  readonly usage: readonly string[];
  /** Every variant or size the component takes, as the props name them. */
  readonly variants: readonly string[];
  /** Every state a user can put it in, for example `disabled`, `focus-visible`, `open`. */
  readonly states: readonly string[];
  /** The checklist, item by item, with what the browser checks observed. */
  readonly a11y: readonly CatalogA11yResult[];
  /** Repository-relative path of the real component file (or files). */
  readonly codePaths: readonly string[];
  /**
   * The folder of generated HTML under the top-level design-system `catalog` folder. A foundation
   * entry (colour, spacing, layering) has none: it is read from tokens and source, and a static
   * copy of it would have to restate values in hex or inline styles, which the generated HTML forbids.
   */
  readonly htmlEquivalent?: string;
  /** Who decides a change to the entry; the repository author until a team exists. */
  readonly owner: string;
  /** A place the component departs from the rule or from a sibling, reviewed and kept on purpose. */
  readonly deviations?: readonly string[];
}

export const REQUIRED_TEXT_FIELDS = ['name', 'intent', 'owner'] as const;
export const REQUIRED_LIST_FIELDS = ['usage', 'variants', 'states', 'a11y', 'codePaths'] as const;

/** The fields a finished entry still lacks; empty when it is complete. */
export function missingEntryFields(entry: CatalogEntry): string[] {
  const missing: string[] = [];
  for (const field of REQUIRED_TEXT_FIELDS) {
    if (entry[field].trim() === '') missing.push(field);
  }
  for (const field of REQUIRED_LIST_FIELDS) {
    if (entry[field].length === 0) missing.push(field);
  }
  // Optional, but when present it must name a folder.
  if (entry.htmlEquivalent !== undefined && entry.htmlEquivalent.trim() === '') {
    missing.push('htmlEquivalent');
  }
  for (const item of entry.a11y) {
    if (item.check.trim() === '' || item.result.trim() === '') missing.push('a11y item');
  }
  return missing;
}
