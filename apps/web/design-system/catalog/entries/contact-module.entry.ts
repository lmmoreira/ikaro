import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'ContactModule',
  intent:
    'The contact section of a tenant’s hotsite: the business address, phone, email, WhatsApp and social links, as a plain list or as icon rows, with an optional map.',
  usage: [
    'It is one of the hotsite modules a manager arranges in the editor; the public page and the editor preview both render it through `HotsiteModuleView`.',
    'The business details (address, phone, email, social links) come from the tenant’s business info, not from the module; the module only chooses which to show. A detail the business has not filled in is never shown, whatever the toggle says.',
    'Pick `list` for a compact block of text and `icon-cards` when each channel deserves a labelled row; Instagram and Facebook show by default unless switched off.',
    'The map embeds the business address beside the details; it needs a network, so it is not shown in the catalog.',
    'The section never reads a dashboard token: colours, radius, fonts and link colour come from the tenant’s `--ba-*` branding.',
    'What a tenant may customise: the title and eyebrow, the display style, which channels show, the WhatsApp button label, the map, and (through the branding) colours, radius, heading weight and case, section spacing.',
  ],
  variants: [
    'displayStyle: list',
    'displayStyle: icon-cards',
    'WhatsApp, Instagram and Facebook links',
    'custom WhatsApp label',
  ],
  states: [
    'default branding',
    'custom branding (gallery only)',
    'only some channels shown',
    'a channel the business has not filled in is hidden',
    'hover and focus on a link',
  ],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/shells/hotsite/components/ContactModule.tsx',
    'apps/web/shells/hotsite/components/ContactModuleLayouts.tsx',
    'apps/web/shells/hotsite/components/HotsiteSectionShell.tsx',
  ],
  htmlEquivalent: 'contact-module',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `var(--ba-*)` styles by design and shows the default branding only; the custom brandings are gallery-only.',
    'The map embed loads a remote page, so no story turns it on.',
  ],
};
