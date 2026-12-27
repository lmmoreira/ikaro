import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'AboutModule',
  intent:
    'The “about us” section of a tenant’s hotsite: a title, an optional eyebrow, a body in restricted Markdown and an optional photo.',
  usage: [
    'It is one of the hotsite modules a manager arranges in the editor; the public page and the editor preview both render it through `HotsiteModuleView`.',
    'Pick the variant by how much the story needs: `split` for copy beside a photo, `editorial` for a long single column under a wide photo, `bleed` when the photo runs to the edge of the page.',
    '`imagePosition` puts the photo on the left or the right in `split` and `bleed`; without a photo the copy takes the section alone.',
    'The body is restricted Markdown (paragraphs, emphasis, lists, links), never HTML.',
    'The section never reads a dashboard token: colours, radius and fonts come from the tenant’s `--ba-*` branding.',
    'What a tenant may customise: the title, eyebrow, body, photo, variant and photo side, and (through the branding) colours, radius, fonts, heading weight and case, section spacing.',
  ],
  variants: [
    'variant: split, photo on the right',
    'variant: split, photo on the left',
    'variant: editorial',
    'variant: bleed',
    'without a photo',
  ],
  states: ['default branding', 'custom branding (gallery only)', 'short content'],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/shells/hotsite/components/AboutModule.tsx',
    'apps/web/shells/hotsite/components/RestrictedMarkdown.tsx',
    'apps/web/shells/hotsite/components/HotsiteSectionShell.tsx',
  ],
  htmlEquivalent: 'about-module',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `var(--ba-*)` styles by design and shows the default branding only; the custom brandings are gallery-only.',
  ],
};
