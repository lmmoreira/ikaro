import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'ChoiceCard',
  intent:
    'A selectable card: a title and a hint inside a bordered button, one of a few mutually exclusive options.',
  usage: [
    'Lay two to four of them in a grid ("Hora marcada" / "Sessão", "Fixo" / "Por etapas", a role).',
    'It is a toggle button (`aria-pressed`), not a radio; a wrapping `<label>` radio drawn as a card is `Radio`.',
    'The chosen card has the `--ring` edge and the `--accent` fill; the choice is also carried by `aria-pressed`, never colour alone.',
  ],
  variants: ['selected', 'disabled'],
  states: [
    'unselected',
    'selected',
    'disabled',
    'focus (the browser focus ring)',
    'hover (pointer only)',
  ],
  a11y: standardA11y({
    pointer: 'the hover fill applies with a mouse and leaves nothing behind after a tap',
  }),
  codePaths: ['apps/web/shared/components/ui/choice-card.tsx'],
  htmlEquivalent: 'choice-card',
  owner: 'repository author',
  deviations: [
    'The chosen edge is `--ring` (the same blue-500); the resting edge and hover are `--border` and `--surface-panel` (were slate-200 and slate-50). The resting edge is about 1.2:1 on white; the card is identified by its text.',
  ],
};
