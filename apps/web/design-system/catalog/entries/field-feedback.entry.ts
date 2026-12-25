import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'FieldFeedback',
  intent: 'The error message under one field; it renders nothing without a message.',
  usage: [
    "Give it the `id` the field's `aria-describedby` points at; set `aria-invalid` on the field.",
    'It states what to fix ("Informe um telefone válido."), never only that something is wrong.',
    'It is a field message and has no `role`; the form-level outcome is `FeedbackMessage` in the action pane.',
    '`FIELD_ARIA_INVALID_CLASS` is the one invalid look the five controls apply from `aria-invalid`; `FIELD_INVALID_CLASS` is the same look for a target that cannot carry `aria-invalid` (a popover trigger button, a card label).',
  ],
  variants: ['testId'],
  states: ['message', 'empty (renders nothing)'],
  a11y: standardA11y({
    target: 'a message is not a control',
    keyboard: 'a message has no focus of its own',
  }),
  codePaths: ['apps/web/shared/components/ui/field-feedback.tsx'],
  htmlEquivalent: 'field-feedback',
  owner: 'repository author',
  deviations: [
    'The text colour moved from red-600 to --destructive (red-600, 1.7% darker), and FIELD_INVALID_CLASS from red-600 with a 40% red-50 tint to the solid destructive tokens: the one invalid look.',
  ],
};
