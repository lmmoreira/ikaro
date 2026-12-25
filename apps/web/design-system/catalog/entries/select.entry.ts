import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Select',
  intent:
    'A custom choice control (Radix) with a styled list, for options that need more than a platform picker.',
  usage: [
    'Use it for a longer or richer list on desktop-first screens; for a short flat list or a mobile picker use `NativeSelect`.',
    'Build it from `Select`, `SelectTrigger`, `SelectValue`, `SelectContent` and `SelectItem`; group with `SelectGroup`, `SelectLabel`, `SelectSeparator`.',
    'The trigger carries the accessible name (`aria-label` or a `Label` with `htmlFor` on its id); an invalid one sets `aria-invalid` on the trigger.',
    'Enter, Space or an arrow key opens the list; arrows move, Enter selects, Escape closes and focus returns to the trigger.',
    'Inside a dialog or sheet pass `container` to `SelectContent` so the list portals into the overlay.',
  ],
  variants: [
    'position: popper (default) | item-aligned',
    'SelectGroup with SelectLabel',
    'SelectSeparator',
  ],
  states: [
    'closed with placeholder',
    'closed with a value',
    'open',
    'item highlighted (focus)',
    'invalid (aria-invalid on the trigger)',
    'disabled',
  ],
  a11y: standardA11y({
    keyboard:
      'Tab reaches the trigger; Enter, Space or ArrowDown opens the list, arrows move, Enter selects, Escape closes and focus returns to the trigger',
    target:
      'the trigger is 36 px high and full width; list items are 28 px high with 8 px gaps inside a popover list (the list is an item of a composite widget)',
  }),
  codePaths: ['apps/web/shared/components/ui/select.tsx'],
  htmlEquivalent: 'select',
  owner: 'repository author',
  deviations: [
    'The trigger and the highlighted item draw focus with focus:outline-hidden (a transparent outline that forced colors paints) beside the ring and the muted fill, instead of outline-none.',
    'The trigger now draws the unified invalid look from aria-invalid; it had none.',
  ],
};
