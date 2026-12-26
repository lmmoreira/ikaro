import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'Avatar',
  intent: 'A round image with a fallback, for a person or a tenant (Radix Avatar).',
  usage: [
    'Use `Avatar` with `AvatarImage` and `AvatarFallback`: the fallback shows until the image has loaded, or when it fails. A row list uses `InitialsAvatar` instead.',
    'The default size is `size-8`; pass a `className` for another size, on the root and the fallback together.',
    'The image state is not a story: Radix swaps the picture in after the browser has loaded it, so the catalog (rendered without a network) always shows the fallback.',
  ],
  variants: ['className'],
  states: ['fallback', 'sizes'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/avatar.tsx'],
  htmlEquivalent: 'avatar',
  owner: 'repository author',
};
