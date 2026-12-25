import type { CatalogEntry } from '../catalog-entry';

export const entry: CatalogEntry = {
  name: 'FeedbackMessage',
  intent: 'Tells the user the outcome of what they just did, in the place they are looking.',
  usage: [
    'An error is announced (`role="alert"`) and states what could not be done; a success is a status (`<output>`) and states what was done.',
    'Opens with the outcome in the title; a body and a hint are optional and short. The hint is drawn at full strength in the message colour, never faded with opacity.',
    'A retry button only where retrying can help; its label is the pt-BR "Tentar novamente".',
    '`size="inline"` is for a row action, one line beside the control; the default size is for a form or a pane.',
    "Inside an `ActionPane` give it as the pane's `feedback`, never as a second message box. A field message is not this component.",
    '`focusOnMount` moves focus to the message when the user must read it before anything else.',
  ],
  variants: ['variant: error', 'variant: success', 'size: default', 'size: inline'],
  states: ['rest', 'with hint', 'with retry', 'focused on mount'],
  a11y: [
    { check: 'axe with colour contrast, at 390 and 1280', result: 'no violation in any story' },
    { check: 'keyboard and focus order', result: 'Tab visits the controls in reading order' },
    {
      check: 'focus indicator, also in forced colors',
      result: 'every focused control draws an outline (forced colors) or a ring',
    },
    { check: 'target size (2.5.8)', result: 'every enabled control is at least 24 by 24 CSS px' },
    { check: 'reduced motion', result: 'only colour changes of 150 ms run' },
    {
      check: 'reflow at 320 and 640 CSS px (400% and 200% zoom)',
      result: 'no sideways scroll and no clipped content',
    },
    { check: 'announcement', result: 'an error is role=alert, a success is an <output> status' },
  ],
  codePaths: ['apps/web/shared/components/ui/feedback-message.tsx'],
  htmlEquivalent: 'feedback-message',
  owner: 'repository author',
  deviations: [
    'The error and success colours moved from red-300/50/800 and green-300/50/800 to the --destructive-* and --success-* tokens, which hold the same values: no visible change.',
    'The message border is not held to 3:1 (WCAG 1.4.11): the title and body carry the information, the border only frames it.',
  ],
};
