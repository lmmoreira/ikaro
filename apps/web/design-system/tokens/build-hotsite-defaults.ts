import { applyBranding } from '../../features/platform/hotsite/apply-branding';
import { DEFAULT_HOTSITE_BRANDING } from '../../features/platform/hotsite/default-branding';
import { FONT_MAP } from '../../features/platform/hotsite/font-config';
import type { TokenDeclaration } from './read-semantic-tokens';

export interface HotsiteDefaults {
  readonly brandingTokens: readonly TokenDeclaration[];
  readonly fontFamilies: readonly TokenDeclaration[];
}

const FONT_VARIABLE = /^var\((--font-[a-z0-9-]+)\)$/;

// `applyBranding` points the heading and body fonts at `var(--font-inter)`, which `next/font`
// defines in the app. A static prototype has no `next/font`, so each variable `FONT_MAP` names is
// defined as the family it stands for, with a generic fallback.
function fontFamilies(): TokenDeclaration[] {
  return Object.entries(FONT_MAP).map(([family, reference]) => {
    const variable = FONT_VARIABLE.exec(reference);
    if (!variable) throw new Error(`FONT_MAP entry for ${family} is not a var(--font-*) reference`);
    return { name: variable[1], value: `'${family}', sans-serif` };
  });
}

// The `--ba-*` defaults every freshly provisioned tenant starts with, from the real derivation.
export function buildHotsiteDefaults(branding = DEFAULT_HOTSITE_BRANDING): HotsiteDefaults {
  const brandingTokens = Object.entries(applyBranding(branding)).map(([name, value]) => ({
    name,
    value: String(value),
  }));
  return { brandingTokens, fontFamilies: fontFamilies() };
}
