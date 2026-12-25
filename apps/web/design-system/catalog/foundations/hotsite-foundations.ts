import type { HotsiteBrandingResponse } from '@ikaro/types';
import { applyBranding } from '../../../features/platform/hotsite/apply-branding';
import { DEFAULT_HOTSITE_BRANDING } from '../../../features/platform/hotsite/default-branding';
import { buildHotsiteDefaults } from '../../tokens/build-hotsite-defaults';

// The hotsite foundations (TD78 Story 6a), catalogued apart from the SaaS ones: a tenant chooses
// them in the editor, so each value below is what the real `applyBranding()` returns for one choice,
// never a number typed here. A `--ba-*` token belongs to the hotsite tree only (CLAUDE.md §8).
type Radius = HotsiteBrandingResponse['borderRadius'];
type Spacing = HotsiteBrandingResponse['spacing'];
type Shadow = HotsiteBrandingResponse['shadowStyle'];

// A `Record` over the union, so the compiler fails when the editor gains a choice this list lacks.
const RADII: Record<Radius, true> = { sharp: true, rounded: true, pill: true, soft: true };
const SPACINGS: Record<Spacing, true> = { compact: true, comfortable: true, spacious: true };
const SHADOWS: Record<Shadow, true> = { none: true, subtle: true, strong: true };

export interface HotsiteChoice {
  /** The value the tenant picks in the editor. */
  readonly choice: string;
  /** The CSS value `applyBranding()` derives from it. */
  readonly value: string;
}

export interface HotsiteFoundations {
  readonly radius: readonly HotsiteChoice[];
  readonly sectionSpacing: readonly HotsiteChoice[];
  readonly shadow: readonly HotsiteChoice[];
  /** Every `--ba-*` token the default branding emits, in the order `applyBranding()` returns them. */
  readonly tokens: readonly { readonly name: string; readonly value: string }[];
  /** The font families a tenant can choose, as the CSS variable each loads. */
  readonly fonts: readonly { readonly family: string; readonly variable: string }[];
}

// One reading of the real `applyBranding()` per enum value.
function readings<T extends string>(
  choices: Record<T, true>,
  patch: (choice: T) => Partial<HotsiteBrandingResponse>,
  token: `--ba-${string}`,
): HotsiteChoice[] {
  return (Object.keys(choices) as T[]).map((choice) => ({
    choice,
    value: String(applyBranding({ ...DEFAULT_HOTSITE_BRANDING, ...patch(choice) })[token]),
  }));
}

export function readHotsiteFoundations(): HotsiteFoundations {
  const defaults = buildHotsiteDefaults();
  return {
    radius: readings(RADII, (borderRadius) => ({ borderRadius }), '--ba-radius'),
    sectionSpacing: readings(SPACINGS, (spacing) => ({ spacing }), '--ba-section-py'),
    shadow: readings(SHADOWS, (shadowStyle) => ({ shadowStyle }), '--ba-shadow'),
    tokens: defaults.brandingTokens,
    fonts: defaults.fontFamilies.map(({ name, value }) => ({
      family: value.replace(/^'([^']+)'.*$/, '$1'),
      variable: name,
    })),
  };
}
