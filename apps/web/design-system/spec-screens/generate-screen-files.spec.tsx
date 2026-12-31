// @vitest-environment jsdom
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { classesInStylesheet, unresolvedClasses } from '../css/stylesheet-classes';
import { SPEC_JOURNEYS } from './journeys';
import { REPOSITORY_ROOT, renderJourneyFiles, type ScreenFile } from './render-screens';

vi.mock('next/navigation', async () => (await import('../shells/navigation-mock')).navigationMock);

// `pnpm design-system:screens` sets this and the spec writes the pages; every other run compares.
const WRITE = process.env.DESIGN_SYSTEM_WRITE === '1';

describe.each(SPEC_JOURNEYS.map((journey) => [journey.id, journey] as const))(
  'the spec screens of %s',
  (id, journey) => {
    let files: ScreenFile[] = [];

    beforeAll(async () => {
      files = await renderJourneyFiles(journey);
      if (!WRITE) return;
      for (const file of files) {
        const target = join(REPOSITORY_ROOT, file.path);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, file.content);
      }
    }, 120_000);

    it('are the screens the journey manifest lists, no more and no less', () => {
      const manifest = JSON.parse(
        readFileSync(join(REPOSITORY_ROOT, `journeys/${id}.manifest.json`), 'utf8'),
      ) as { prototypeDir: string; screens: { file: string }[] };
      expect(manifest.prototypeDir).toBe(journey.directory);
      const listed = manifest.screens.map((screen) => screen.file).sort();
      expect(journey.screens.map((screen) => screen.file).sort()).toEqual(listed);
      const committed = readdirSync(join(REPOSITORY_ROOT, journey.directory))
        .filter((file) => file !== 'index.html')
        .sort();
      expect(committed).toEqual(listed);
    });

    it('equal the committed pages', () => {
      for (const file of files) {
        const target = join(REPOSITORY_ROOT, file.path);
        expect(existsSync(target), `${file.path} is missing: run pnpm design-system:screens`).toBe(
          true,
        );
        expect(readFileSync(target, 'utf8') === file.content, `${file.path} is stale`).toBe(true);
      }
    });

    it('are byte-identical on a second and third run', async () => {
      expect(await renderJourneyFiles(journey)).toEqual(files);
      expect(await renderJourneyFiles(journey)).toEqual(files);
    }, 120_000);

    it('use only classes the compiled stylesheet defines', () => {
      const known = classesInStylesheet(
        readFileSync(join(REPOSITORY_ROOT, 'design-system/css/prototype.css'), 'utf8'),
      );
      for (const file of files) {
        const body = file.content.replace(/<script[\s\S]*?<\/script>/g, '');
        expect(unresolvedClasses(body, known), file.path).toEqual([]);
      }
    });
  },
);
