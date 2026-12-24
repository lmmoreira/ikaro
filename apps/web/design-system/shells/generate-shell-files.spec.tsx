// @vitest-environment jsdom
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { renderShellFiles } from './render-shells';

vi.mock('next/navigation', async () => (await import('./navigation-mock')).navigationMock);

const OUTPUT_DIRECTORY = join(__dirname, '..', '..', '..', '..', 'design-system', 'shells');
// `pnpm design-system:shells` sets this and the spec writes the files; every other run compares.
const WRITE = process.env.DESIGN_SYSTEM_WRITE === '1';

// The drift guard for the shell partials: the committed files are what the real components render
// now. A shell, a nav entry or a translation changed without `pnpm design-system:shells` fails here.
describe('generated shell files', () => {
  it('equal the committed files (or write them when DESIGN_SYSTEM_WRITE=1)', async () => {
    const files = await renderShellFiles();
    if (WRITE) {
      for (const file of files) {
        const target = join(OUTPUT_DIRECTORY, file.path);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, file.content);
      }
      return;
    }
    for (const file of files) {
      const target = join(OUTPUT_DIRECTORY, file.path);
      expect(existsSync(target), `${file.path} is missing: run pnpm design-system:shells`).toBe(
        true,
      );
      expect(readFileSync(target, 'utf8') === file.content, `${file.path} is stale`).toBe(true);
    }
  }, 120_000);

  it('are byte-identical on three consecutive runs', async () => {
    const runs = [await renderShellFiles(), await renderShellFiles(), await renderShellFiles()];
    expect(runs[1]).toEqual(runs[0]);
    expect(runs[2]).toEqual(runs[0]);
  }, 120_000);
});
