import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { generateTokenFiles } from './generate-token-files';
import { buildHotsiteDefaults } from './build-hotsite-defaults';

const webRoot = join(__dirname, '..', '..');
const repoRoot = join(webRoot, '..', '..');
const outputDir = join(repoRoot, 'design-system', 'tokens');
const globalsCss = readFileSync(join(webRoot, 'app/globals.css'), 'utf8');
const tailwindThemeCss = readFileSync(
  createRequire(__filename).resolve('tailwindcss/theme.css'),
  'utf8',
);

// The drift guard: the committed stylesheets in design-system/tokens/ are what the generator
// produces now. A token changed in globals.css (or applyBranding) without `pnpm design-system:tokens`
// fails here, in the unit job.
describe('generated token files', () => {
  it.each(
    generateTokenFiles({ globalsCss, tailwindThemeCss }).map((f) => [f.path, f.content] as const),
  )('committed %s equals the generated output', (path, content) => {
    expect(readFileSync(join(outputDir, path), 'utf8')).toBe(content);
  });

  it('keeps the old prototype --ba-* defaults: tokens.css values equal the generated ones', () => {
    const generated = new Map(
      buildHotsiteDefaults().brandingTokens.map((t) => [t.name, t.value.toLowerCase()]),
    );
    const legacy: Record<string, string> = {
      '--ba-primary': '#2563eb',
      '--ba-secondary': '#eff6ff',
      '--ba-background': '#ffffff',
      '--ba-text': '#111827',
      '--ba-radius': '8px',
      '--ba-section-py': '5rem',
      '--ba-shadow': '0 1px 3px rgba(0,0,0,0.10)'.toLowerCase(),
      '--ba-btn-text': '#ffffff',
      '--ba-btn-border': '#2563eb',
      '--ba-btn-hover-bg': '#2563eb',
      '--ba-hero-text': '#ffffff',
      '--ba-field-border': '#888c93',
    };
    for (const [name, value] of Object.entries(legacy)) {
      const resolved = generated.get(name)?.replace('var(--ba-primary)', '#2563eb');
      expect(resolved).toBe(value);
    }
    expect(generated.get('--ba-heading-font')).toBe('var(--font-inter)');
  });

  it('customer-shell.css imports ik-tokens.css first and no longer defines the repointed --ik-* values', () => {
    const shell = readFileSync(join(repoRoot, 'journeys/shared/customer-shell.css'), 'utf8');
    expect(shell).toMatch(/@import url\('\.\.\/\.\.\/design-system\/tokens\/ik-tokens\.css'\);/);
    for (const name of [
      '--ik-primary',
      '--ik-on-primary',
      '--ik-soft',
      '--ik-text',
      '--ik-bg',
      '--ik-border',
    ]) {
      expect(shell).not.toMatch(new RegExp(`^\\s*${name}\\s*:`, 'm'));
    }
  });

  it('tokens.css imports hotsite-defaults.css and keeps no hand-copied --ba-* default', () => {
    const tokens = readFileSync(join(repoRoot, 'journeys/shared/tokens.css'), 'utf8');
    expect(tokens).toMatch(
      /@import url\('\.\.\/\.\.\/design-system\/tokens\/hotsite-defaults\.css'\);/,
    );
    expect(tokens).not.toMatch(/^\s*--ba-[a-z-]+\s*:/m);
  });
});
