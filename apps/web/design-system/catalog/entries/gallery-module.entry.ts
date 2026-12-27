import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'GalleryModule',
  intent:
    'The photo section of a tenant’s hotsite: a titled set of images in one of four layouts, with an optional “show more” and a lightbox.',
  usage: [
    'It is one of the hotsite modules a manager arranges in the editor; the public page and the editor preview both render it through `HotsiteModuleView`.',
    'Pick the layout by the photos: `grid` for uniform tiles, `masonry` when the photos keep their own proportions, `featured` for one hero photo with up to four beside it (needs at least three photos, fewer fall back to `grid`), `portfolio` for curated work.',
    '`maxVisible` hides the photos beyond it behind a “show more” button (grid, masonry and portfolio); `featured` always shows its first five.',
    'A photo may carry a before/after badge (and a caption, drawn over the bottom of the photo); a click or Enter on a tile opens it in a lightbox instead of leaving the page.',
    'A module with no photos renders nothing.',
    'The section never reads a dashboard token: colours, radius and the button look come from the tenant’s `--ba-*` branding.',
    'What a tenant may customise: the title and eyebrow, the layout, the photos, captions and before/after tags, `maxVisible`, the featured side, and (through the branding) colours, radius, button style, heading weight and case, section spacing.',
  ],
  variants: [
    'layout: grid',
    'layout: masonry',
    'layout: featured (left or right)',
    'layout: portfolio',
    'before/after badge',
  ],
  states: [
    'default branding',
    'custom branding (gallery only)',
    'show more (photos beyond maxVisible)',
    'featured with fewer than three photos (falls back to grid)',
    'hover and focus on a tile and on the show-more button',
  ],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/shells/hotsite/components/GalleryModule.tsx',
    'apps/web/shells/hotsite/components/GalleryGrid.tsx',
    'apps/web/shells/hotsite/components/GalleryItem.tsx',
    'apps/web/shells/hotsite/components/HotsiteSectionShell.tsx',
  ],
  htmlEquivalent: 'gallery-module',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `var(--ba-*)` styles by design and shows the default branding only; the custom brandings are gallery-only.',
    'In the right-hand featured layout the lead photo comes first in the document and is drawn on the right, so on a wide screen Tab reaches it before the photos on its left. Kept: the main photo is read first. `catalog.pw.ts` (`TAB_ORDER_DEVIATIONS`) fails when this stops being true.',
    'The lightbox opens on a click and is not shown; the photos are inline SVG data URIs, not the tenant’s uploads.',
  ],
};
