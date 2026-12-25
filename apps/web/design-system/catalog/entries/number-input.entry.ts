import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'NumberInput',
  intent:
    'A numeric field that shows its unit inside the field, so no one guesses minutes from hours.',
  usage: [
    'Use it for every number that has a unit (minutes, days, points, a currency); the `unit` is required and already translated.',
    '`unitPosition="suffix"` (default) puts the unit after the number; `"prefix"` before it, for a currency symbol.',
    'The field is one bordered box holding the unit and a borderless input: `className` and `wrapperClassName` both style the box (width, placement), never the inner input.',
    'Props such as `id`, `min`, `step`, `inputMode`, `aria-*` and `data-testid` go to the inner `<input>`; the unit is its description (`aria-describedby`).',
    'An invalid one sets `aria-invalid`; the box shows the cue. Browser spin buttons are hidden.',
  ],
  variants: [
    'unitPosition: suffix',
    'unitPosition: prefix',
    'className / wrapperClassName: the box',
  ],
  states: [
    'rest',
    'hover',
    'focus (the box draws the ring)',
    'filled',
    'invalid (aria-invalid)',
    'disabled (the box dims)',
  ],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/number-input.tsx'],
  htmlEquivalent: 'number-input',
  owner: 'repository author',
  deviations: [
    'The unit used to be an overlay on the input with a computed inline padding (`calc(Nch + 1.75rem)`); it is now an in-flow sibling inside the box, so nothing is measured and no style attribute is rendered. The look is the same; callers that passed border, background or focus classes to the input now pass them to the box, or drop them. Also changed: a disabled one dims its input and edge while the unit keeps full colour (axe measures the unit on its own), a read-only one takes the --muted fill, a press on the unit or the padding focuses the input, and the old gray fills of the disabled callers are gone.',
  ],
};
