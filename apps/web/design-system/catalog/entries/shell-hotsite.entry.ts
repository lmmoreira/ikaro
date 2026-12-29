import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Hotsite shell',
  intent:
    'The page frame of a tenant\u2019s public hotsite: the tenant root, the auth bar, the page content and the footer, in the tenant\u2019s own branding.',
  usage: [
    'It belongs to the tenant-branded hotsite context (docs/DESIGN_SYSTEM.md § 1): it reads `--ba-*` through `applyBranding()` and never a dashboard token. It must not change by a pixel as a side effect of any design-system work.',
    'The frame is the tenant layout\u2019s root (`#hotsite-root`, the tenant\u2019s body font), `HotsiteAuthBar`, the page and `Footer`. The page modules and the booking flow are the page content, catalogued as their own entries.',
    'The auth bar reads the visitor\u2019s session after the page loads and shows a skeleton until it answers, then one of three bars: signed out, customer, staff (`Components/Hotsite auth bar` states each).',
    'The hotsite has no skip link: it is a documented deviation, not a decision (below).',
    'A prototype includes the generated partial for one session state (`design-system/shells/hotsite/<state>.html`).',
  ],
  variants: ['loading', 'signed out', 'signed-in customer', 'signed-in staff'],
  states: ['loading (skeleton)', 'default branding', 'custom branding (gallery only)'],
  a11y: standardA11y({
    axe: 'no violation with colour contrast, at 390 and 1280, under the default and both custom brandings; the page-level rules stay off here because the story is a frame around content a page supplies',
  }),
  codePaths: [
    'apps/web/design-system/shells/hotsite-frame.tsx',
    'apps/web/shells/hotsite/components/HotsiteAuthBar.tsx',
    'apps/web/shells/hotsite/components/Footer.tsx',
    'apps/web/app/[slug]/layout.tsx',
  ],
  owner: 'repository author',
  shell: { context: 'hotsite', partials: ['hotsite'] },
  deviations: [
    'The hotsite has no skip link. The dashboard and customer shells have one; the hotsite is left unchanged because no design-system story may alter it. A link visible only on focus would not move a pixel, so it can be added later with the threshold-0 comparison of docs/DESIGN_SYSTEM.md § 15; it is an open item (docs/DESIGN_SYSTEM.md § 14), landmarks and a short header meet WCAG 2.4.1 meanwhile.',
    'The story draws the frame from `hotsite-frame.tsx`, which the shell generator also renders, so the two cannot drift; the real layout (`app/[slug]/layout.tsx`) is a server component the catalog cannot mount, and `shells.spec.tsx` checks it still has the root the frame writes.',
    'Nothing fails CI when a hotsite shell piece changes and this entry does not: `catalog-coverage` does not scan `shells/hotsite` (Story 20 of TD78). Change the entry in the same commit.',
  ],
};
