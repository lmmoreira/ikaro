import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Tabs',
  intent: 'Switches between sibling panels of one screen without leaving it.',
  usage: [
    "Use it for panels that belong to one record or screen (a customer's agenda, history and points); a different page is a link, not a tab.",
    '`underline` is the page-level look, `segmented` a compact switch inside a card; set it once on `TabsList`.',
    'Arrow keys move and activate, Home and End jump to the ends; a disabled trigger is skipped.',
    'An inactive panel is hidden; a caller that keeps panels mounted (`forceMount`) still gets them hidden.',
  ],
  variants: ['underline', 'segmented'],
  states: [
    'active',
    'inactive',
    'hover (pointer only)',
    'focus (the browser focus ring)',
    'disabled',
  ],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/tabs.tsx'],
  htmlEquivalent: 'tabs',
  owner: 'repository author',
  deviations: [
    'The raw palette moved to tokens: the active tab and ring to --primary and --ring, text to --muted-foreground and --foreground, the divider to --border, the segmented track to --muted and its active pill to --background. Colours shift by at most a step (blue-600 to --primary is 0.6% darker; the segmented inactive text gray-600 is now --muted-foreground, gray-500 adjusted for contrast).',
    '`outline-none` became `outline-hidden` on triggers and panels, so the focus ring is also painted in forced colors.',
  ],
};
