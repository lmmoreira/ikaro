import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BODY_FONT_STACK } from '../entries/foundation-typography.entry';

const webRoot = join(__dirname, '..', '..', '..');
const globalsCss = readFileSync(join(webRoot, 'app/globals.css'), 'utf8');
const themeCss = readFileSync(join(webRoot, 'node_modules/tailwindcss/theme.css'), 'utf8');

const stackOf = (css: string, name: string): string => {
  const match = new RegExp(`${name}:\\s*([^;]+);`).exec(css.replace(/\/\*[\s\S]*?\*\//g, ''));
  return (match?.[1] ?? '').replaceAll(/\s+/g, ' ').trim();
};

describe('the font stack', () => {
  it('declares no Geist variable, which nothing defines or loads (negative guarantee)', () => {
    expect(globalsCss.replace(/\/\*[\s\S]*?\*\//g, '')).not.toContain('--font-geist');
  });

  it('pins the stack the running app measured, which is Tailwind default sans stack', () => {
    const pinned = stackOf(globalsCss, '--font-sans');
    expect(pinned).not.toBe('');
    expect(pinned.replaceAll('"', "'")).toBe(stackOf(themeCss, '--font-sans').replaceAll('"', "'"));
  });

  it('draws the body in that variable and the entry reads it back', () => {
    expect(BODY_FONT_STACK).toBe('var(--font-sans)');
  });
});
