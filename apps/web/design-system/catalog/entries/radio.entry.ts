import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Radio',
  intent: 'The native radio mark: one choice out of several.',
  usage: [
    'Prefer `RadioField`, which adds the label row; a bare `Radio` is for a mark whose label is laid out by the caller.',
    'Radios of one question share a `name` and sit in a `<fieldset>` with a `<legend>`.',
    'Arrow keys move inside the group and Tab leaves it: that is the browser behaviour, kept because it is a native input.',
    'A choice of two that behaves like a setting is `SwitchField`; independent options are `Checkbox`.',
  ],
  variants: ['className: caller spacing'],
  states: ['unselected', 'selected', 'disabled', 'focus (the browser focus ring)'],
  a11y: standardA11y({
    target:
      'a bare 16 px mark is measured by the label it sits in (the label is what a user taps); use CheckboxField so the row is the target by design',
  }),
  codePaths: ['apps/web/shared/components/ui/radio.tsx'],
  htmlEquivalent: 'radio',
  owner: 'repository author',
  deviations: [
    'The border and accent moved from gray-300 and blue-600 to --input and --primary (blue-600, 0.6% darker): no visible change at 16 px.',
    'a bare 16 px mark is measured by the label it sits in (the label is what a user taps); use CheckboxField so the row is the target by design.',
  ],
};
