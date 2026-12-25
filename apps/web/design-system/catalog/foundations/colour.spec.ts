import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readSemanticTokens } from '../../tokens/read-semantic-tokens';
import {
  COLOUR_ROLES,
  readColourFoundation,
  readPalette,
  staleRoles,
  tokenOrigin,
  unroledTokens,
} from './colour';

const webRoot = join(__dirname, '..', '..', '..');
const globalsCss = readFileSync(join(webRoot, 'app/globals.css'), 'utf8');
const themeCss = readFileSync(join(webRoot, 'node_modules/tailwindcss/theme.css'), 'utf8');

const FIXTURE_CSS = (value: string): string => `
:root { --primary: ${value}; --primary-foreground: #ffffff; --brand-new: #123456; }
@theme inline { --color-primary: var(--primary); --color-primary-foreground: var(--primary-foreground); }`;
const FIXTURE_THEME = `@theme { --color-blue-600: oklch(54.6% 0.245 262.881); --color-blue-500: oklch(62.3% 0.214 259.815); }`;

describe('colour foundation', () => {
  it('changes the entry data when a token value changes in a fixture globals.css', () => {
    const before = readColourFoundation(FIXTURE_CSS('oklch(54.6% 0.245 262.881)'), FIXTURE_THEME);
    const after = readColourFoundation(FIXTURE_CSS('oklch(40% 0.1 120)'), FIXTURE_THEME);
    expect(before.find((row) => row.token === '--primary')?.value).toBe(
      'oklch(54.6% 0.245 262.881)',
    );
    expect(after.find((row) => row.token === '--primary')?.value).toBe('oklch(40% 0.1 120)');
    expect(before.find((row) => row.token === '--primary')?.origin).toEqual({
      kind: 'palette',
      step: 'blue-600',
    });
    expect(after.find((row) => row.token === '--primary')?.origin).toEqual({ kind: 'literal' });
  });

  it('fails a token with no role entry (negative control)', () => {
    const { tokens } = readSemanticTokens(FIXTURE_CSS('#000000'));
    expect(unroledTokens(tokens)).toEqual(['--brand-new']);
    expect(readColourFoundation(FIXTURE_CSS('#000000'), FIXTURE_THEME).map((r) => r.token)).toEqual(
      ['--primary', '--primary-foreground'],
    );
  });

  it('has a role for every token of the real globals.css and no role for a removed one', () => {
    const { tokens } = readSemanticTokens(globalsCss);
    expect(unroledTokens(tokens)).toEqual([]);
    expect(staleRoles(tokens)).toEqual([]);
    expect(staleRoles(tokens, { ...COLOUR_ROLES, '--gone': COLOUR_ROLES['--primary'] })).toEqual([
      '--gone',
    ]);
  });

  it('gives every real token its utility alias, so none renders transparent', () => {
    const rows = readColourFoundation(globalsCss, themeCss);
    expect(rows.filter((row) => row.utility === '(no alias)').map((row) => row.token)).toEqual([]);
    expect(rows).toHaveLength(Object.keys(COLOUR_ROLES).length);
  });

  it('reads the origin of the real tokens: a palette step, a tuned step or a literal', () => {
    const origin = (token: string) =>
      readColourFoundation(globalsCss, themeCss).find((row) => row.token === token)?.origin;
    expect(origin('--border')).toEqual({ kind: 'palette', step: 'gray-200' });
    expect(origin('--primary')).toEqual({ kind: 'tuned', nearest: 'blue-600' });
    expect(origin('--background')).toEqual({ kind: 'literal' });
  });

  it('reads the palette of the real theme', () => {
    expect(readPalette(themeCss).get('gray-200')).toBe('oklch(92.8% 0.006 264.531)');
    expect(tokenOrigin('not a colour', new Map())).toEqual({ kind: 'literal' });
  });
});
