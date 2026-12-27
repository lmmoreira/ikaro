import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'SlotPicker (hotsite look)',
  intent: 'The grid of time slots of the chosen day, on the tenant’s public booking page.',
  usage: [
    'This entry is the tenant hotsite look, `SlotPickerHotsiteView`; `SlotPicker` fetches the slots and renders it for `variant="hotsite"`. The dashboard look is a separate implementation (`SlotPickerView`, entry `Slot picker`).',
    'A slot takes the tenant’s radius and secondary and primary colours; it shows the appointment start and its end without the buffer. A slot inside the minimum notice carries a dot in the staff flow.',
    'No slot shows an amber notice on the tenant’s radius; a failed load shows the branded message with a retry.',
    'What a tenant may customise: primary and secondary colours, the corner radius and the body font.',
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
    'apps/web/features/booking/components/public/SlotPickerHotsiteView.tsx',
    'apps/web/features/booking/components/public/SlotPicker.tsx',
  ],
  htmlEquivalent: 'slot-picker-hotsite',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `var(--ba-*)` styles by design and shows the default branding only; the custom brandings are gallery-only.',
    'The selected slot is a fixed blue (`border-blue-600 bg-blue-600 text-white`, with a blue shadow) on every tenant, and the hover is `hover:bg-blue-50`; neither follows the tenant’s primary colour. They are kept because changing them moves hotsite pixels. Open question for the owner: derive them from `--ba-primary` and `--ba-btn-text`.',
  ],
};
