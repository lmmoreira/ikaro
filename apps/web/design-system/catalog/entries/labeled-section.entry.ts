import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'LabeledSection',
  intent: 'A block of a dashboard screen under its uppercase label.',
  usage: [
    "The frame is the `<section>`, the `SectionLabel` and the gap between the label and the content; what goes below (a `Card`, a list, a photo grid) is the caller's.",
    "It carries no card or layout props; spacing from the caller's own layout goes in `className`.",
  ],
  variants: ['title', 'className'],
  states: ['default'],
  a11y: standardA11y(),
  codePaths: ['apps/web/shared/components/ui/labeled-section.tsx'],
  htmlEquivalent: 'labeled-section',
  owner: 'repository author',
};
