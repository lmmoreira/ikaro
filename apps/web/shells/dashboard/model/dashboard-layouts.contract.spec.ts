import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const DASHBOARD_APP_DIR = path.resolve(__dirname, '../../../app/dashboard');

// The pages that deliberately sit outside the sectioned shell (the staff login and the suspended
// notice), so no banner and no navigation reaches them.
const OUTSIDE_THE_SHELL = ['login', 'suspended'];

// The banner is mounted once, in `DashboardShell`: a section whose layout renders it, directly or
// through one of the two shared wrappers, shows the banner with no edit of its own. A layout that
// skips all three silently has none. The layouts are async server components that read the session
// cookie, so they are read as source here; what the wrappers then show is under test in
// `DashboardShellBanner.spec.tsx`.
const SHELL_RENDERING = /<(DashboardShell|DashboardSectionShell|DashboardLayoutShell)[\s>]/;

function sectionDirectories(): string[] {
  return readdirSync(DASHBOARD_APP_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !OUTSIDE_THE_SHELL.includes(entry.name))
    .map((entry) => entry.name);
}

function hasPage(directory: string): boolean {
  return readdirSync(path.join(DASHBOARD_APP_DIR, directory), {
    recursive: true,
    withFileTypes: true,
  }).some((entry) => entry.isFile() && entry.name === 'page.tsx');
}

describe('the dashboard section layouts', () => {
  const sections = sectionDirectories().filter(hasPage);

  it('finds the dashboard sections, the billing section among them', () => {
    expect(sections.length).toBeGreaterThanOrEqual(11);
    expect(sections).toContain('billing');
  });

  it.each(sections)('/dashboard/%s has its own layout', (section) => {
    expect(existsSync(path.join(DASHBOARD_APP_DIR, section, 'layout.tsx'))).toBe(true);
  });

  it.each(sections)(
    '/dashboard/%s renders the dashboard shell, so it shows the banner',
    (section) => {
      const source = readFileSync(path.join(DASHBOARD_APP_DIR, section, 'layout.tsx'), 'utf8');

      expect(source).toMatch(SHELL_RENDERING);
    },
  );

  it('keeps the root layout free of a shell: each section owns its own', () => {
    const source = readFileSync(path.join(DASHBOARD_APP_DIR, 'layout.tsx'), 'utf8');

    expect(source).not.toMatch(SHELL_RENDERING);
  });
});
