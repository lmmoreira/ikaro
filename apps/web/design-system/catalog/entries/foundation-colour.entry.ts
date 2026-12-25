import globalsCss from '../../../app/globals.css?raw';
import themeCss from 'tailwindcss/theme.css?raw';
import type { CatalogEntry } from '../catalog-entry';
import { readColourFoundation } from '../foundations/colour';

// Every row is read from `app/globals.css` and Tailwind's theme when the catalog renders;
// `foundations/colour.spec.ts` fails a token that has no role.
export const COLOUR_ROWS = readColourFoundation(globalsCss, themeCss);
export { ABSENT_COLOUR_ROLES } from '../foundations/colour';

export const entry: CatalogEntry = {
  name: 'Colour',
  intent:
    'The semantic colour tokens of the dashboard, the customer account and the feature screens, with the role and the origin of each.',
  usage: [
    'Draw colour from a token (`bg-primary`, `text-muted-foreground`), not from a palette step (`text-gray-500`): a token is tuned to meet WCAG 2.2 AA on its pair.',
    'A foreground token goes on its own surface: `--primary-foreground` on `--primary`, `--card-foreground` on `--card`.',
    'A field edge is `--input` (3:1), never `--border`; the focus ring is `--ring`.',
    'The hotsite never reads these tokens: it draws `--ba-*` from the tenant branding (see Foundations/Hotsite colour). A dashboard component never reads `--ba-*`.',
    '`warning`, `info` and chart colours do not exist: do not invent them; ask for the token first.',
  ],
  variants: ['brand', 'neutral', 'surface', 'border and focus', 'semantic', 'sidebar'],
  states: ['rest'],
  a11y: [
    {
      check: 'colour contrast of the pairs the system draws',
      result:
        '`tokens/contrast.spec.ts` measures each inventoried pair, and sweeps every component source file for a text colour and an opaque background in the same class list; a pair under 4.5:1 (3:1 for graphics) fails unless it is on the reviewed list. The sweep does not see a background inherited from an ancestor, a state variant (`hover:`) or a translucent background (the sidebar role badge, `bg-blue-600/25`), so a passing sweep is not complete contrast verification. A second sweep fails any `opacity-*` under 100 over text, an icon or a card unless the element is a disabled control (`cursor-not-allowed` or `pointer-events-none`) or sits on the reviewed opacity list with its reason',
    },
    {
      check: 'axe with colour contrast, at 390 and 1280',
      result: 'no violation in any foundation story',
    },
    {
      check: 'reflow at 320 and 640 CSS px (400% and 200% zoom)',
      result: 'rows wrap to one column; no sideways scroll and no clipped content',
    },
  ],
  codePaths: ['apps/web/app/globals.css', 'apps/web/design-system/tokens/token-pairs.ts'],
  owner: 'repository author',
};
