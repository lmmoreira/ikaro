import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lineHeightValue, readTailwindTheme } from './tailwind-theme';

const FIXTURE = `
@theme default {
  --spacing: 0.25rem;
  --breakpoint-sm: 40rem;
  --breakpoint-md: 48rem;
  --container-xs: 20rem;
  --text-sm: 0.875rem;
  --text-sm--line-height: calc(1.25 / 0.875);
  --text-5xl: 3rem;
  --text-5xl--line-height: 1;
  --font-weight-bold: 700;
  --leading-tight: 1.25;
  --tracking-wide: 0.025em;
  --radius-lg: 0.5rem;
  --shadow-sm: 0 1px 3px 0 rgb(0 0 0 / 0.1),
    0 1px 2px -1px rgb(0 0 0 / 0.1);
  --text-shadow-sm: 0 1px 1px black;
  --ease-out: cubic-bezier(0, 0, 0.2, 1);
  --animate-spin: spin 1s linear infinite;
  --default-transition-duration: 150ms;
  --default-transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
}`;

describe('readTailwindTheme', () => {
  it('reads every foundation group from a fixture theme', () => {
    const theme = readTailwindTheme(FIXTURE);
    expect(theme.spacingUnit).toBe('0.25rem');
    expect(theme.breakpoints).toEqual([
      { key: 'sm', value: '40rem' },
      { key: 'md', value: '48rem' },
    ]);
    expect(theme.containers).toEqual([{ key: 'xs', value: '20rem' }]);
    expect(theme.type).toEqual([
      { key: 'sm', size: '0.875rem', lineHeight: '1.4286' },
      { key: '5xl', size: '3rem', lineHeight: '1' },
    ]);
    expect(theme.fontWeights).toEqual([{ key: 'bold', value: '700' }]);
    expect(theme.leadings).toEqual([{ key: 'tight', value: '1.25' }]);
    expect(theme.trackings).toEqual([{ key: 'wide', value: '0.025em' }]);
    expect(theme.radii).toEqual([{ key: 'lg', value: '0.5rem' }]);
    expect(theme.eases).toEqual([{ key: 'out', value: 'cubic-bezier(0, 0, 0.2, 1)' }]);
    expect(theme.animations).toEqual([{ key: 'spin', value: 'spin 1s linear infinite' }]);
    expect(theme.defaultDuration).toBe('150ms');
    expect(theme.defaultEase).toBe('cubic-bezier(0.4, 0, 0.2, 1)');
  });

  it('keeps a multi-line shadow on one line and leaves a text shadow out of the shadows', () => {
    expect(readTailwindTheme(FIXTURE).shadows).toEqual([
      { key: 'sm', value: '0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)' },
    ]);
  });

  it('fails when a type step has no line height', () => {
    const broken = FIXTURE.replace('--text-5xl--line-height: 1;', '');
    expect(() => readTailwindTheme(broken)).toThrow('--text-5xl--line-height');
  });

  it('fails when the stylesheet has no theme block', () => {
    expect(() => readTailwindTheme('body { color: red; }')).toThrow('@theme');
  });

  it('yields the same keys from the real theme file', () => {
    const real = readTailwindTheme(
      readFileSync(join(__dirname, '../../../node_modules/tailwindcss/theme.css'), 'utf8'),
    );
    expect(real.spacingUnit).toBe('0.25rem');
    expect(real.breakpoints.map((step) => step.key)).toEqual(['sm', 'md', 'lg', 'xl', '2xl']);
    expect(real.type.map((step) => step.key)).toContain('base');
    expect(real.radii.map((step) => step.key)).toContain('lg');
    expect(real.shadows.map((step) => step.key)).toContain('md');
    expect(real.eases.map((step) => step.key)).toEqual(['in', 'out', 'in-out']);
    expect(real.defaultDuration).toBe('150ms');
  });

  it('shows a calculated line height as its number', () => {
    expect(lineHeightValue('calc(1.5 / 1)')).toBe('1.5');
    expect(lineHeightValue('1')).toBe('1');
  });
});
