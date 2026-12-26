import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'SlotPicker (dashboard look)',
  intent: 'The grid of time slots of the chosen day, in the staff and customer-account screens.',
  usage: [
    'This entry is the dashboard look, `SlotPickerView`; `SlotPicker` fetches the slots and renders it for `variant="dashboard"`. The tenant hotsite look is a different implementation in `SlotPicker` and is not in this entry.',
    'Each slot shows the appointment start and its end without the buffer; a slot inside the minimum notice carries a dot in the staff flow.',
    'No slot shows an amber notice; a failed load shows the feedback message with a retry.',
  ],
  variants: ['noticeStarts'],
  states: [
    'default slot',
    'selected slot',
    'within notice dot',
    'empty',
    'loading',
    'load error',
    'focus (the browser focus ring)',
    'hover (pointer only)',
  ],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/features/booking/components/public/SlotPickerView.tsx',
    'apps/web/features/booking/components/public/SlotPicker.tsx',
  ],
  htmlEquivalent: 'slot-picker',
  owner: 'repository author',
  deviations: [
    'Supersedes `journeys/shared/reschedule-picker.css` (`.slotp-*`, `.pk-*`), which stays untouched until Story 20.',
    'The dashboard look moved from inline styles to classes with the same values (`rounded-xl`), so the generated HTML has no inline style; it looks the same.',
  ],
};
