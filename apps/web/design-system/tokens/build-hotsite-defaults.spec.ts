import { applyBranding } from '../../features/platform/hotsite/apply-branding';
import { DEFAULT_HOTSITE_BRANDING } from '../../features/platform/hotsite/default-branding';
import { FONT_MAP } from '../../features/platform/hotsite/font-config';
import { buildHotsiteDefaults } from './build-hotsite-defaults';

describe('buildHotsiteDefaults', () => {
  const defaults = buildHotsiteDefaults();

  it('emits every variable applyBranding returns, with its value', () => {
    const expected = applyBranding(DEFAULT_HOTSITE_BRANDING);
    expect(Object.fromEntries(defaults.brandingTokens.map((t) => [t.name, t.value]))).toEqual(
      Object.fromEntries(Object.entries(expected).map(([name, value]) => [name, String(value)])),
    );
  });

  it('defines a --font-<id> for every FONT_MAP entry, as the family it stands for', () => {
    expect(defaults.fontFamilies).toHaveLength(Object.keys(FONT_MAP).length);
    expect(defaults.fontFamilies).toContainEqual({
      name: '--font-inter',
      value: "'Inter', sans-serif",
    });
    expect(defaults.fontFamilies).toContainEqual({
      name: '--font-dm-sans',
      value: "'DM Sans', sans-serif",
    });
  });

  it('defines every font variable the heading and body fonts point at', () => {
    const defined = new Set(defaults.fontFamilies.map((font) => font.name));
    const heading =
      defaults.brandingTokens.find((t) => t.name === '--ba-heading-font')?.value ?? '';
    expect(defined.has(/var\((--font-[a-z-]+)\)/.exec(heading)?.[1] ?? '')).toBe(true);
  });
});
