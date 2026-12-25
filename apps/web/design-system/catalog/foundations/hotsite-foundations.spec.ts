import { readColourFoundation } from './colour';
import { readHotsiteFoundations } from './hotsite-foundations';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const webRoot = join(__dirname, '..', '..', '..');

describe('hotsite foundations', () => {
  const foundations = readHotsiteFoundations();

  it('reads one value per enum value from the real applyBranding()', () => {
    expect(foundations.radius).toEqual([
      { choice: 'sharp', value: '0px' },
      { choice: 'rounded', value: '8px' },
      { choice: 'pill', value: '9999px' },
      { choice: 'soft', value: '24px' },
    ]);
    expect(foundations.sectionSpacing).toEqual([
      { choice: 'compact', value: '3rem' },
      { choice: 'comfortable', value: '5rem' },
      { choice: 'spacious', value: '8rem' },
    ]);
    expect(foundations.shadow.map((reading) => reading.choice)).toEqual([
      'none',
      'subtle',
      'strong',
    ]);
    expect(foundations.shadow[0].value).toBe('none');
    expect(foundations.shadow[2].value).toContain('rgba(0,0,0,0.20)');
  });

  it('lists the fonts a tenant can choose, each with the variable it loads', () => {
    expect(foundations.fonts).toContainEqual({ family: 'Inter', variable: '--font-inter' });
    expect(foundations.fonts).toContainEqual({ family: 'DM Sans', variable: '--font-dm-sans' });
    expect(foundations.fonts).toHaveLength(10);
  });

  it('names only hotsite tokens, and no SaaS token name appears in the hotsite sheet', () => {
    const saasNames = readColourFoundation(
      readFileSync(join(webRoot, 'app/globals.css'), 'utf8'),
      readFileSync(join(webRoot, 'node_modules/tailwindcss/theme.css'), 'utf8'),
    ).map((row) => row.token);
    const hotsiteNames = foundations.tokens.map((token) => token.name);
    expect(hotsiteNames.every((name) => name.startsWith('--ba-'))).toBe(true);
    expect(hotsiteNames.filter((name) => saasNames.includes(name))).toEqual([]);
    expect(foundations.tokens.map((token) => token.name)).toContain('--ba-primary');
  });

  it('and no --ba-* name appears in the SaaS sheet', () => {
    const saasNames = readColourFoundation(
      readFileSync(join(webRoot, 'app/globals.css'), 'utf8'),
      readFileSync(join(webRoot, 'node_modules/tailwindcss/theme.css'), 'utf8'),
    ).map((row) => row.token);
    expect(saasNames.filter((name) => name.startsWith('--ba-'))).toEqual([]);
  });
});
