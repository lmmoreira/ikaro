import { describe, expect, it } from 'vitest';
import { dashboardTokenNames, poisonCss, tokenKind } from './hotsite-isolation';

describe('the token inventory of the hotsite isolation check', () => {
  const names = dashboardTokenNames();

  it('reads both stylesheets the app compiles: globals.css and Tailwind theme.css', () => {
    expect(names).toContain('--primary'); // globals.css
    expect(names).toContain('--radius-md'); // theme.css
    expect(names).toContain('--shadow-md'); // theme.css
    expect(names).toContain('--color-red-500'); // theme.css palette
  });

  it('gives each token the sentinel type of what it draws', () => {
    expect(tokenKind('--primary')).toBe('colour');
    expect(tokenKind('--color-red-500')).toBe('colour');
    expect(tokenKind('--radius-md')).toBe('radius');
    expect(tokenKind('--radius')).toBe('radius');
    expect(tokenKind('--shadow-md')).toBe('shadow');
    expect(tokenKind('--font-sans')).toBe('font');
    expect(tokenKind('--font-weight-bold')).toBe('exempt');
  });

  it('exempts only the families no branded component draws a tenant-owned thing with', () => {
    const families = new Set(
      names
        .filter((name) => tokenKind(name) === 'exempt')
        .map((name) => /^--([a-z]+)/.exec(name)?.[1]),
    );
    expect([...families].sort()).toEqual(
      [
        'animate',
        'aspect',
        'blur',
        'breakpoint',
        'container',
        'default',
        'ease',
        'font',
        'leading',
        'perspective',
        'spacing',
        'text',
        'tracking',
      ].sort(),
    );
  });

  it('writes one declaration per typed token and none for an exempt one', () => {
    const { css, exempt } = poisonCss([
      '--primary',
      '--radius-md',
      '--shadow-sm',
      '--tracking-wide',
    ]);
    expect(css).toContain('--primary: rgb(7, 13, 0) !important;');
    expect(css).toContain('--radius-md: 13.37px !important;');
    expect(css).toContain('--shadow-sm: 0 0 0 1px rgb(7, 13, 250) !important;');
    expect(css).not.toContain('--tracking-wide');
    expect(exempt).toEqual(['--tracking-wide']);
  });
});
