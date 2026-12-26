import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readPalette } from '../catalog/foundations/colour';
import { readSemanticTokens } from './read-semantic-tokens';

const webRoot = join(__dirname, '..', '..');
const globalsCss = readFileSync(join(webRoot, 'app/globals.css'), 'utf8');
const themeCss = readFileSync(join(webRoot, 'node_modules/tailwindcss/theme.css'), 'utf8');
const { tokens, colorAliases } = readSemanticTokens(globalsCss);
const palette = readPalette(themeCss);

// The `--tone-*` family adopted by `Badge`, `Notice` and `InitialsAvatar` (TD78 Story 8). Each token
// is the palette step those components drew before, so adopting it moves no pixel: this table is
// the intended step, written out, and the value must equal the real Tailwind theme's.
const TONE_STEPS: Record<string, string> = {};
const HUES = [
  'blue',
  'green',
  'orange',
  'yellow',
  'red',
  'violet',
  'teal',
  'amber',
  'emerald',
  'rose',
  'slate',
];
for (const hue of HUES) {
  TONE_STEPS[`--tone-${hue}-tint`] = `${hue}-100`;
  TONE_STEPS[`--tone-${hue}-ink`] = hue === 'slate' ? 'slate-600' : `${hue}-800`;
}
for (const hue of ['blue', 'amber', 'violet']) {
  TONE_STEPS[`--tone-${hue}-wash`] = `${hue}-50`;
  TONE_STEPS[`--tone-${hue}-edge`] = `${hue}-200`;
}

describe('the tone tokens', () => {
  it('declares exactly the tokens the table names', () => {
    const declared = tokens.map((token) => token.name).filter((name) => name.startsWith('--tone-'));
    expect(declared.sort()).toEqual(Object.keys(TONE_STEPS).sort());
  });

  it.each(Object.entries(TONE_STEPS))('%s is the palette step %s', (name, step) => {
    const value = tokens
      .find((token) => token.name === name)
      ?.value.replace(/\/\*.*$/, '')
      .trim();
    expect(palette.get(step)).toBeDefined();
    expect(value).toBe(palette.get(step));
  });

  it.each(Object.keys(TONE_STEPS))('aliases %s as a Tailwind colour', (name) => {
    const alias = colorAliases.find((entry) => entry.name === `--color-${name.slice(2)}`);
    expect(alias?.value).toBe(`var(${name})`);
  });

  it('fails a token that is set to a neighbouring step (negative control)', () => {
    const wrong = TONE_STEPS['--tone-blue-tint'] === 'blue-200' ? 'blue-100' : 'blue-200';
    expect(palette.get(wrong)).not.toBe(palette.get(TONE_STEPS['--tone-blue-tint']));
  });
});
