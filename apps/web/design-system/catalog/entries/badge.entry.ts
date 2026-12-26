import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Badge',
  intent: 'A small rounded chip that names a status, a kind or a count.',
  usage: [
    'Use a tone for what a chip means: `neutral`, `info`, `success`, `warning` carry a fixed meaning; `yellow`, `red`, `slate`, `violet`, `teal` and `amber` are the colours of a status or kind map (a booking status, a recurrence, a guest).',
    'A chip names its tone (`variant`); it never passes its own colour class. The colours are the `--tone-*` tokens.',
    '`default`, `secondary`, `destructive` and `outline` are solid and outlined chips; `soft-violet`, `soft-blue` and `soft-amber` are bordered soft chips for a flag on a card.',
    'A chip is not a control: it takes no focus and no click. State is never colour alone, the chip always carries its text.',
  ],
  variants: ['variant', 'size'],
  states: [
    'default',
    'secondary',
    'destructive',
    'outline',
    'neutral',
    'info',
    'success',
    'warning',
    'yellow',
    'red',
    'slate',
    'violet',
    'teal',
    'amber',
    'soft-violet',
    'soft-blue',
    'soft-amber',
    'size sm',
  ],
  a11y: standardA11y({
    target: 'a chip is not a control: it takes no focus and has no target',
    keyboard: 'a chip is not in the tab order',
    focus: 'a chip takes no focus, so it draws no focus indicator',
    pointer: 'a chip has no hover colour',
  }),
  codePaths: ['apps/web/shared/components/ui/badge.tsx'],
  htmlEquivalent: 'badge',
  owner: 'repository author',
  deviations: [
    'The tinted tones moved from the raw palette to the `--tone-*` tokens, each the same step as before (no visible change). `neutral` is `--muted` on `--muted-foreground` (was gray-100 on gray-600): the text is a shade lighter and still 4.5:1.',
    'Every chip that passed its own colour class now names a tone: the booking status chips, the guest and recurrence chips, the service card flags and the active chip (emerald-700 text became the `success` tone, green-800).',
    'The booking-card and exception-row status chips lost their 1 px transparent border (every tone is `border-0`), so each is 2 px smaller in both directions. The service card flags (`soft-violet`, `soft-blue`) went from 700 to 800 ink, and the hotsite editor selection chip is the default `bg-primary` (blue-600 within 1% of before) instead of `bg-blue-600`.',
  ],
};

export const BADGE_VARIANTS = [
  'default',
  'secondary',
  'destructive',
  'outline',
  'neutral',
  'info',
  'success',
  'warning',
  'yellow',
  'red',
  'slate',
  'violet',
  'teal',
  'amber',
  'soft-violet',
  'soft-blue',
  'soft-amber',
] as const;
export const BADGE_SIZES = ['default', 'sm'] as const;
