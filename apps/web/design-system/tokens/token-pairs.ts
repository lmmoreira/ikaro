// The inventory of colour pairs the shared UI primitives (`shared/components/ui/*.tsx`) actually
// draw, one entry per pair with the file that draws it. A pair is listed only where a source file
// shows the foreground on the background: a token that merely exists, or two tokens that never
// meet on screen, are not pairs. The boundary is the `ui` folder; a feature that combines a token
// with a palette utility (`text-gray-600`) is outside it, because a palette step is not a token.
//
// WCAG 2.2 thresholds by role (https://www.w3.org/TR/WCAG22/): text 4.5:1 (1.4.3), the graphical
// objects and component boundaries a user needs to find and operate a control 3:1 (1.4.11).
// Disabled and out-of-range controls are exempt from both (1.4.3 inactive components).
export type PairRole = 'text' | 'non-text';

export interface PairColor {
  readonly token: string;
  // A translucent fill (`bg-destructive-tint/40`) is composited over `over` before measuring. A
  // token that starts with `#` is a literal colour (`#ffffff` is `text-white`), for a pair the
  // dashboard sidebar draws in white at an opacity.
  readonly alpha?: number;
  readonly over?: string | PairColor;
}

export interface TokenPair {
  readonly foreground: PairColor;
  readonly background: PairColor;
  readonly role: PairRole;
  readonly state: string;
  readonly usedBy: readonly string[];
}

export const REQUIRED_RATIO: Record<PairRole, number> = { text: 4.5, 'non-text': 3 };

const text = (
  foreground: string,
  background: string,
  state: string,
  usedBy: string[],
): TokenPair => ({
  foreground: { token: foreground },
  background: { token: background },
  role: 'text',
  state,
  usedBy,
});

const nonText = (
  foreground: string,
  background: string,
  state: string,
  usedBy: string[],
): TokenPair => ({
  foreground: { token: foreground },
  background: { token: background },
  role: 'non-text',
  state,
  usedBy,
});

const WHITE = '#ffffff';
const sidebarText = (alpha: number | undefined, state: string): TokenPair => ({
  foreground: { token: WHITE, alpha, over: '--sidebar' },
  background: { token: '--sidebar' },
  role: 'text',
  state,
  usedBy: ['Sidebar.tsx'],
});

// A class list the sweep in `contrast.spec.ts` reports that is not a pair on screen. Each entry
// names the file, the pair as the sweep prints it (`foreground|background`) and the reason it was
// reviewed. The hotsite tree is never changed by this story (a tenant configures it), so a pair
// there is recorded here, not fixed. A reviewed entry whose pair no longer appears fails the spec.
export interface ReviewedSweepPair {
  readonly file: string;
  readonly pair: string;
  readonly reason: string;
}

export const REVIEWED_SWEEP_PAIRS: readonly ReviewedSweepPair[] = [
  {
    file: 'shells/dashboard/components/Sidebar.tsx',
    pair: 'white/60|blue-600',
    reason:
      'a disabled item (opacity-40, exempt from 1.4.3 as an inactive component) and the active item share one cn() call, and a disabled item is never the active one',
  },
  {
    file: 'shells/dashboard/components/SchedulingExceptionsNavItem.tsx',
    pair: 'white/60|blue-600',
    reason:
      'same as Sidebar.tsx: the disabled and the active branch of one cn() call never coexist',
  },
  {
    file: 'features/platform/components/public/LeadFormSuccess.tsx',
    pair: 'white|green-600',
    reason:
      'an aria-hidden decorative check glyph with fixed colours inside the tenant hotsite, which this story does not change',
  },
  {
    file: 'features/platform/components/public/LeadFormTerminalCard.tsx',
    pair: 'red-600|red-100',
    reason:
      'an aria-hidden decorative glyph with fixed colours inside the tenant hotsite, which this story does not change',
  },
];

// Combinations the scan in `contrast.spec.ts` finds in a class list that are not a measurable pair:
// a disabled control (WCAG 1.4.3 exempts inactive components) or the branches of a conditional.
// Each is reviewed and named with its reason.
export const REVIEWED_NOT_PAIRS: Record<string, string> = {
  'subtle-foreground|muted': 'disabled control: exempt from WCAG 1.4.3 (pill-select.tsx)',
  'primary-foreground|background':
    'two branches of one conditional class list, never drawn together (filter-chip.tsx)',
};

export const TOKEN_PAIRS: readonly TokenPair[] = [
  text('--foreground', '--background', 'rest', [
    'input.tsx',
    'textarea.tsx',
    'select.tsx',
    'filter-chip.tsx',
    'calendar.tsx',
    'dialog.tsx',
    'alert-dialog.tsx',
  ]),
  text('--card-foreground', '--card', 'rest', ['card.tsx']),
  text('--popover-foreground', '--popover', 'rest', ['select.tsx']),
  text('--primary-foreground', '--primary', 'rest', [
    'button.tsx',
    'badge.tsx',
    'calendar.tsx',
    'filter-chip.tsx',
    'pill-select.tsx',
  ]),
  {
    foreground: { token: '--primary-foreground' },
    background: { token: '--primary', alpha: 0.9, over: '--background' },
    role: 'text',
    state: 'hover',
    usedBy: ['button.tsx'],
  },
  text('--secondary-foreground', '--secondary', 'rest', ['button.tsx', 'badge.tsx']),
  text('--destructive-foreground', '--destructive', 'rest', ['button.tsx', 'badge.tsx']),
  text('--accent-foreground', '--accent', 'rest', ['button.tsx', 'pill-multi-select.tsx']),
  text('--foreground', '--muted', 'hover and focus', ['button.tsx', 'select.tsx']),
  text('--foreground', '--surface-app', 'rest', ['app shell page background']),
  text('--foreground', '--destructive-tint', 'invalid field text', [
    'input.tsx',
    'color-picker.tsx',
    'pill-select.tsx',
  ]),
  text('--muted-foreground', '--muted', 'hover', ['button.tsx']),
  text('--primary', '--accent', 'hover', ['button.tsx']),
  text('--muted-foreground', '--background', 'rest', [
    'button.tsx',
    'dialog.tsx',
    'alert-dialog.tsx',
    'calendar.tsx',
    'color-picker.tsx',
    'number-input.tsx',
  ]),
  text('--subtle-foreground', '--background', 'placeholder', [
    'input.tsx',
    'textarea.tsx',
    'color-picker.tsx',
  ]),
  {
    foreground: { token: '--subtle-foreground' },
    background: { token: '--destructive-tint' },
    role: 'text',
    state: 'placeholder, invalid field',
    usedBy: ['input.tsx', 'color-picker.tsx'],
  },
  text('--destructive', '--background', 'error text and link', ['button.tsx', 'color-picker.tsx']),
  text('--destructive', '--destructive-tint', 'destructive-outline hover', ['button.tsx']),
  text('--destructive-text', '--destructive-tint', 'error message', ['feedback-message.tsx']),
  text('--success-text', '--success-tint', 'success message', ['feedback-message.tsx']),
  text('--primary', '--background', 'link and selected text', ['button.tsx', 'calendar.tsx']),
  nonText('--subtle-foreground', '--background', 'drag handle icon', ['drag-handle.tsx']),
  nonText('--ring', '--background', 'focus ring', [
    'button.tsx',
    'input.tsx',
    'select.tsx',
    'calendar.tsx',
  ]),
  nonText('--destructive', '--background', 'invalid border', [
    'input.tsx',
    'pill-select.tsx',
    'color-picker.tsx',
  ]),
  nonText('--input', '--background', 'field boundary', [
    'input.tsx',
    'textarea.tsx',
    'select.tsx',
    'native-select.tsx',
    'color-picker.tsx',
  ]),
  // The dashboard sidebar draws white at an opacity over --sidebar. text-white/40 and /35 were
  // 3.80 and 3.21; the rail now uses /50 (5.23) for its quiet text.
  sidebarText(undefined, 'tenant name and active item text'),
  sidebarText(0.9, 'nav item hover'),
  sidebarText(0.75, 'sign-out icon hover'),
  sidebarText(0.6, 'nav item'),
  sidebarText(0.5, 'tenant slug, section label and sign-out icon'),
  {
    foreground: { token: WHITE },
    background: { token: 'oklch(54.6% 0.245 262.881)' }, // blue-600
    role: 'text',
    state: 'active nav item (bg-blue-600)',
    usedBy: ['Sidebar.tsx'],
  },
  {
    foreground: { token: WHITE, alpha: 0.6, over: { token: WHITE, alpha: 0.1, over: '--sidebar' } },
    background: { token: WHITE, alpha: 0.1, over: '--sidebar' },
    role: 'text',
    state: 'staff role badge',
    usedBy: ['Sidebar.tsx'],
  },
];
