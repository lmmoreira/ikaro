import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'ColorPicker',
  intent: 'Picks a hex colour from a swatch popover or by typing it.',
  usage: [
    'Use it for a brand colour in the hotsite editor; the hex field is always visible and holds the raw typed value, the validation error and the hint.',
    'The swatch opens a saturation and hue picker; Escape closes it and focus returns to the swatch.',
    'Do not use the native colour input: it opens an OS dialog.',
  ],
  variants: ['hint', 'error'],
  states: ['valid hex', 'invalid hex', 'empty', 'open', 'focus (the browser focus ring)'],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/shared/components/ui/color-picker.tsx',
    'apps/web/shared/components/ui/popover.tsx',
  ],
  htmlEquivalent: 'color-picker',
  owner: 'repository author',
  deviations: [
    "Its generated HTML leaves out the swatch background colour: it is the user's own value, set as an inline style by the real component, and the generated HTML forbids inline styles. The structure and classes are there; the colour itself is in the story.",
    'The open picker (saturation and hue) has no generated HTML: react-colorful draws it from a stylesheet it injects at run time, so a static copy would be an unstyled box. The open state is shown in the gallery only.',
    "The two sliders draw a 2 px focus outline from `PICKER_FOCUS_CLASS` with important declarations: react-colorful's own `outline: none` is injected unlayered and beats every Tailwind layer. The browser check found the sliders with no focus indicator.",
    '`defaultOpen` was added so the open state can be shown without a click.',
  ],
};
