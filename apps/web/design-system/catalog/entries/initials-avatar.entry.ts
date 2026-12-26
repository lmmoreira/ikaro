import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'InitialsAvatar',
  intent: "A round avatar with a name's initials, for the dashboard row lists.",
  usage: [
    'Use it at the start of a row of people or resources; it is decorative (`aria-hidden`), the row names the item.',
    '`avatarToneAt(index)` cycles five tones so neighbouring rows differ; `slate` is the default and the colour of a row with no position.',
    'Initials are at most two letters; a missing name draws none.',
  ],
  variants: ['tone'],
  states: ['blue', 'emerald', 'amber', 'violet', 'rose', 'slate', 'no name', 'long name'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/initials-avatar.tsx'],
  htmlEquivalent: 'initials-avatar',
  owner: 'repository author',
  deviations: [
    'The tones are the `--tone-*` tokens: the text is step 800 (was 700; slate stays 600), a shade darker on the same tint.',
  ],
};
