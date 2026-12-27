import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'TrialSignupCtaModule',
  intent:
    'A band on the platform owner’s own hotsite that invites a visitor to start a free trial: a title, an optional subtitle and one button.',
  usage: [
    'Only the platform-owner tenant may hold this module (`OWNER_ONLY_HOTSITE_MODULE_TYPES`); an ordinary tenant’s hotsite never has it.',
    'The button always links to the trial page `/ikaro-trial`; the target is not a setting.',
    'Pick `centered` for a short promise or `left-aligned` to sit with left-aligned neighbours.',
    'The band is painted with the tenant’s secondary colour and its text takes the matching derived tokens; a section surface chosen in the editor overrides both.',
    'The section never reads a dashboard token: colours, radius, fonts and the button look come from the tenant’s `--ba-*` branding.',
    'What a tenant may customise: the title, subtitle and button label, the variant, the section surface, and (through the branding) colours, radius, button style, heading weight and case.',
  ],
  variants: ['variant: centered', 'variant: left-aligned', 'with and without a subtitle'],
  states: ['default branding', 'custom branding (gallery only)', 'hover and focus on the button'],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/shells/hotsite/components/TrialSignupCtaModule.tsx',
    'apps/web/shells/hotsite/components/HotsiteSectionShell.tsx',
  ],
  htmlEquivalent: 'trial-signup-cta-module',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `var(--ba-*)` styles by design and shows the default branding only; the custom brandings are gallery-only.',
  ],
};
