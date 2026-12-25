import type { CatalogEntry } from '../catalog-entry';
import { readHotsiteFoundations } from '../foundations/hotsite-foundations';

// What the real `applyBranding()` derives from the default branding and from each editor choice.
export const HOTSITE = readHotsiteFoundations();

export const entry: CatalogEntry = {
  name: 'Hotsite colour and shape',
  intent:
    'The `--ba-*` foundations of the tenant hotsite, catalogued apart from the SaaS ones: a tenant chooses them in the editor, so this sheet shows the defaults and the choices, not a fixed design.',
  usage: [
    'A `--ba-*` token is read only inside the hotsite tree and the tenant-branded customer flows; the dashboard and the account never read one.',
    'A hotsite component never reads a SaaS token (`--primary`, `--muted`): it draws `--ba-*`, and paints `var(--ba-background)` on a full-page surface.',
    'Radius, section spacing and shadow are enum choices; `applyBranding()` turns each into the value shown here.',
    'Fonts come from `FONT_MAP`: the tenant picks a family and the page loads its `--font-*` variable.',
    'The hotsite is configured by the tenant: nothing in this catalog changes how it looks.',
  ],
  variants: ['colour tokens', 'radius', 'section spacing', 'shadow', 'fonts'],
  states: ['rest'],
  a11y: [
    {
      check: 'axe with colour contrast, at 390 and 1280',
      result: 'no violation in any foundation story',
    },
    {
      check: 'reflow at 320 and 640 CSS px (400% and 200% zoom)',
      result: 'rows wrap to one column; no sideways scroll and no clipped content',
    },
    {
      check: 'contrast of a tenant palette',
      result:
        '`pickReadableColor` raises a text colour to 4.5:1 against its surface; `deriveHeroTextColor` only picks the better of two colours it is given, so a tenant palette whose colours are all alike is not guaranteed 4.5:1 (`applyBranding()`). This sheet shows the default palette only, which is measured',
    },
  ],
  codePaths: [
    'apps/web/features/platform/hotsite/apply-branding.ts',
    'apps/web/features/platform/hotsite/default-branding.ts',
    'apps/web/features/platform/hotsite/font-config.ts',
  ],
  owner: 'repository author',
};
