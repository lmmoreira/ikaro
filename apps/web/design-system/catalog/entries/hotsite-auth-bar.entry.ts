import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'HotsiteAuthBar',
  intent:
    'The top bar of a tenant’s hotsite: the brand mark, the staff-area link, the page navigation, and the sign-in link or the signed-in visitor’s menu.',
  usage: [
    'It is the one top bar of every hotsite page; the navigation module’s links and call to action sit inside it, never in a second header.',
    'The public bar reads the visitor’s session after the page loads (never on the server, so the page stays cacheable) and shows a skeleton until it answers, then one of three bars: signed out, customer, staff.',
    'The signed-out bar and the editor preview’s bar are the same markup (`HotsiteAuthBarSignedOut`), so they cannot drift apart.',
    'Navigation links show inline from the `md` breakpoint; on a narrow screen they collapse into a menu button that opens a full-width panel and closes on Escape, on an outside click and when a link is tapped.',
    'The bar never reads a dashboard token: the fill, text, links and the call-to-action button come from the tenant’s `--ba-*` branding (the secondary colour and its derived text colour).',
    'What a tenant may customise: the logo (or the name’s initial), the navigation links and their order, the call-to-action label and target, and through the branding the colours, button style and radius.',
  ],
  variants: [
    'signed out (public visitor)',
    'navigation links and call to action',
    'navigation links only',
    'no navigation',
    'signed-in customer',
    'signed-in staff',
  ],
  states: [
    'loading (skeleton)',
    'default branding',
    'custom branding (gallery only)',
    'collapsed navigation menu below the `md` breakpoint',
    'hover and focus on a link',
  ],
  a11y: standardA11y(),
  codePaths: [
    'apps/web/shells/hotsite/components/HotsiteAuthBar.tsx',
    'apps/web/shells/hotsite/components/HotsiteAuthBarSignedOut.tsx',
    'apps/web/shells/hotsite/components/HotsiteAuthBarDropdown.tsx',
    'apps/web/shells/hotsite/components/HotsiteNavigation.tsx',
  ],
  htmlEquivalent: 'hotsite-auth-bar',
  owner: 'repository author',
  deviations: [
    'The generated HTML carries inline `var(--ba-*)` styles by design and shows the default branding only; the custom brandings are gallery-only.',
    'The signed-in customer and staff bars exist only after the session request answers, which a static render cannot wait for: they are gallery-only. The stories answer that request from a stub (no network), per state.',
  ],
};
