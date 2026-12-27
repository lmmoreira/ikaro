import { describe, expect, it } from 'vitest';
import { applyBranding } from '../../features/platform/hotsite/apply-branding';
import { contrastRatio } from '../../features/platform/hotsite/color-math';
import { ALL_PRESETS, CUSTOM_PRESETS } from './branding';

const MIN_TEXT = 4.5;
const HEX = /^#[0-9a-f]{6}$/i;

// A token holds a hex, `transparent` or a reference to another token (`var(--ba-primary)`).
function resolve(tokens: Record<string, string>, name: string): string {
  const value = tokens[name] ?? '';
  const reference = /^var\((--ba-[a-z-]+)\)$/.exec(value);
  return reference ? resolve(tokens, reference[1]) : value;
}

// The text pairs a branded component draws on the tenant's colours: the page text on the page, the
// derived text on the secondary surface, and a button's text on its fill (an outline or ghost button
// has no fill, so its text sits on the page).
function pairs(tokens: Record<string, string>): { name: string; ratio: number }[] {
  const fillToken = resolve(tokens, '--ba-btn-bg');
  const fill = HEX.test(fillToken) ? fillToken : tokens['--ba-background'];
  return [
    {
      name: 'text on background',
      ratio: contrastRatio(tokens['--ba-text'], tokens['--ba-background']),
    },
    {
      name: 'secondary text on secondary',
      ratio: contrastRatio(tokens['--ba-secondary-text'], tokens['--ba-secondary']),
    },
    {
      name: 'button text on button fill',
      ratio: contrastRatio(resolve(tokens, '--ba-btn-text'), fill),
    },
  ];
}

describe('the branding presets of the catalog', () => {
  it('has the default and at least two custom brandings', () => {
    expect(ALL_PRESETS[0]?.name).toBe('Default');
    expect(CUSTOM_PRESETS.length).toBeGreaterThanOrEqual(2);
    expect(new Set(ALL_PRESETS.map((preset) => preset.name)).size).toBe(ALL_PRESETS.length);
  });

  it.each(ALL_PRESETS.map((preset) => [preset.name, preset] as const))(
    '%s keeps every text pair at 4.5:1 or better',
    (_name, preset) => {
      const tokens = applyBranding(preset.branding) as Record<string, string>;
      for (const pair of pairs(tokens)) {
        expect(pair.ratio, pair.name).toBeGreaterThanOrEqual(MIN_TEXT);
      }
    },
  );

  it('would catch a palette whose colours are all alike (negative control)', () => {
    const alike = applyBranding({
      ...CUSTOM_PRESETS[0]!.branding,
      primaryColor: '#CCCCCC',
      secondaryColor: '#CCCCCC',
      backgroundColor: '#CCCCCC',
      textColor: '#CCCCCC',
    }) as Record<string, string>;
    expect(Math.min(...pairs(alike).map((pair) => pair.ratio))).toBeLessThan(MIN_TEXT);
  });

  it('differs from the default in colour, radius, button style and spacing', () => {
    const base = ALL_PRESETS[0]!.branding;
    for (const preset of CUSTOM_PRESETS) {
      expect(preset.branding.primaryColor).not.toBe(base.primaryColor);
      expect(preset.branding.borderRadius).not.toBe(base.borderRadius);
      expect(preset.branding.spacing).not.toBe(base.spacing);
    }
    expect(new Set(CUSTOM_PRESETS.map((preset) => preset.branding.buttonStyle)).size).toBe(2);
  });
});
