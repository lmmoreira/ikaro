import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'SwitchField',
  intent: 'A labelled on/off switch for a boolean setting.',
  usage: [
    'Use it for a setting that takes effect as it is toggled or saved with the form; a choice among options is `Radio`, an agreement is `Checkbox`.',
    'The label names the setting, the optional hint says what on means; the whole row is the button (`role="switch"`, `aria-checked`).',
    'It is controlled: pass `checked` and `onChange`; `disabled` keeps showing its value.',
    'State is never colour alone: the thumb moves to the other end.',
  ],
  variants: ['hint', 'testId', 'disabled'],
  states: [
    'off',
    'on',
    'disabled off',
    'disabled on',
    'focus (the browser focus ring)',
    'hover (pointer only)',
  ],
  a11y: standardA11y({
    pointer: 'the hover fill applies with a mouse and leaves nothing behind after a tap',
  }),
  codePaths: ['apps/web/shared/components/ui/switch-field.tsx'],
  htmlEquivalent: 'switch-field',
  owner: 'repository author',
  deviations: [
    'The raw palette moved to tokens: the panel to --surface-panel (was slate-50), the hover to --muted, the on track to --primary (was blue-600, 0.6% darker), the label to --foreground and the hint to --muted-foreground.',
    'The off track is --muted-foreground (gray-500) where it was slate-300: slate-300 against the panel and the white thumb was about 1.4:1, under the 3:1 WCAG 1.4.11 asks of a control state. A visible change, and the only one that is not a rename.',
  ],
};
