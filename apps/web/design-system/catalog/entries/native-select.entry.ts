import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'NativeSelect',
  intent: 'A styled native <select>: the choice control that keeps the platform picker.',
  usage: [
    'Use it when the options are a short, flat list, on mobile, or when `selectOptions` and an empty value must keep working; Radix `Select` cannot do those.',
    'Pair it with a `Label`; an invalid one sets `aria-invalid`.',
    '`wrapperClassName` sets the width (the chevron wrapper lays out in the page); `className` styles the `<select>`.',
    'The height matches the `Select` trigger (36 px).',
  ],
  variants: ['className: the <select>', 'wrapperClassName: width and placement'],
  states: [
    'rest',
    'hover',
    'focus (ring + transparent outline)',
    'selected',
    'invalid (aria-invalid)',
    'disabled (the wrapper dims)',
  ],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/native-select.tsx'],
  htmlEquivalent: 'native-select',
  owner: 'repository author',
  deviations: [
    'The raw palette (blue-500 focus, red-500/red-50 invalid, gray-950 text, gray-500 chevron) moved to --ring, the unified destructive look, --foreground and --muted-foreground: small colour shifts, listed here.',
    'The focus indicator moved from outline-none plus a ring to focus:outline-hidden plus the ring.',
  ],
};
