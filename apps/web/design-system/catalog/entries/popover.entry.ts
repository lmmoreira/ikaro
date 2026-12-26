import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Popover',
  intent: 'Shows a small floating panel anchored to the control that opened it.',
  usage: [
    'Use it for a short menu or a picker that should not take the screen (new-booking menu, date picker, colour and font pickers); a decision that must be answered is a dialog.',
    'Enter or Space on the trigger opens it, Escape closes it and focus returns to the trigger.',
    'It is portalled above the page (z-70 layer) and sized by its caller.',
  ],
  variants: ['align', 'sideOffset', 'container'],
  states: ['closed', 'open', 'focus (the browser focus ring)'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/popover.tsx'],
  htmlEquivalent: 'popover',
  owner: 'repository author',
  deviations: [
    'The raw palette moved to tokens: surface to --popover, text to --popover-foreground, border to --border (the same white and grays, the text a step bluer).',
    '`outline-none` became `outline-hidden`.',
  ],
};
