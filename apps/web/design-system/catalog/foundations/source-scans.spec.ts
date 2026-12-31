import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ANIMATIONS, TRANSITIONS } from '../entries/foundation-motion.entry';
import {
  ICONS,
  ICON_SIZES,
  INLINE_SVG_FILES,
  SAMPLES,
} from '../entries/foundation-iconography.entry';
import { LAYERS } from '../entries/foundation-layering.entry';
import {
  type SourceFile,
  diffAgainstTable,
  readIconModules,
  readSourceFiles,
  scanIconSizes,
  scanIcons,
  scanInlineSvg,
  scanMotion,
  scanPalette,
  scanZIndex,
} from './source-scans';

const file = (path: string, source: string): SourceFile => ({ path, source });
const values = (usages: readonly { value: string }[]): string[] =>
  usages.map((usage) => usage.value);

describe('scanZIndex', () => {
  it('reads a plain and an arbitrary z-index, with or without a variant', () => {
    const found = scanZIndex([
      file('a.tsx', "const a = 'fixed z-10 md:z-[70] -z-10x';"),
      file('b.tsx', "const b = cn('z-[100]', 'hover:z-20');"),
    ]);
    expect(values(found)).toEqual(['10', '20', '70', '100']);
    expect(found[0].files).toEqual(['a.tsx']);
  });

  it('counts uses and files', () => {
    const found = scanZIndex([
      file('a.tsx', "const a = 'z-10'; const b = 'z-10';"),
      file('b.tsx', "const a = 'z-10';"),
    ]);
    expect(found).toEqual([{ value: '10', uses: 3, files: ['a.tsx', 'b.tsx'] }]);
  });
});

describe('scanIcons and scanIconSizes', () => {
  const source = `import { Bell, type LucideIcon, Check as Tick } from 'lucide-react';
    import {
      Plus,
      Search as Magnifier,
    } from "lucide-react";
    const x = <Bell className="h-4 w-4" />; const y = <Plus size={20} />; const z = <Tick className="size-6" />;
    const w = <Magnifier className="h-[18px] w-[18px]" />; const v = <Bell className="size-[1.5rem]" />;`;

  it('reads named, type, aliased and multi-line imports by their exported name', () => {
    expect(values(scanIcons([file('a.tsx', source)]))).toEqual(['Bell', 'Check', 'Plus', 'Search']);
  });

  it('leaves out a type-only import', () => {
    expect(values(scanIcons([file('a.tsx', source)]))).not.toContain('LucideIcon');
  });

  it('reads the size of each drawn icon from h-N, size-N, an arbitrary length and a size prop, under its local name', () => {
    expect(values(scanIconSizes([file('a.tsx', source)]))).toEqual([
      '16px',
      '18px',
      '20px',
      '24px',
    ]);
  });

  it('ignores a file that imports no icon', () => {
    expect(scanIcons([file('a.tsx', "const a = 'h-4';")])).toEqual([]);
  });
});

describe('scanMotion', () => {
  const scan = scanMotion([
    file(
      'a.tsx',
      "const a = 'transition-colors duration-200 hover:animate-pulse ease-out motion-reduce:transition-none';",
    ),
    file('b.tsx', "const b = 'transition duration-and transition-[transform,opacity]';"),
  ]);

  it('reads durations, transitions, easings and animations', () => {
    expect(values(scan.durations)).toEqual(['duration-200']);
    expect(values(scan.transitions)).toEqual([
      'transition',
      'transition-[transform,opacity]',
      'transition-colors',
      'transition-none',
    ]);
    expect(values(scan.easings)).toEqual(['ease-out']);
    expect(values(scan.animations)).toEqual(['animate-pulse']);
  });

  it('lists the files that guard motion for a user who asks for less', () => {
    expect(scan.reducedMotionGuards).toEqual(['a.tsx']);
  });
});

describe('scanPalette and scanInlineSvg', () => {
  it('counts raw palette steps and white, and leaves a token alone', () => {
    const found = scanPalette([
      file('a.tsx', "const a = 'text-gray-500 bg-white/60 bg-muted border-red-200 text-sm';"),
    ]);
    expect(values(found).sort()).toEqual(['gray-500', 'red-200', 'white']);
  });

  it('finds a file that draws an inline svg', () => {
    expect(
      values(scanInlineSvg([file('a.tsx', '<svg viewBox="0 0 1 1" />'), file('b.tsx', '<div />')])),
    ).toEqual(['a.tsx']);
  });
});

describe('diffAgainstTable', () => {
  it('fails a value used in code and absent from the table', () => {
    const used = scanZIndex([file('a.tsx', "const a = 'z-10 z-60';")]);
    expect(diffAgainstTable(used, ['10']).unlisted).toEqual(['60']);
  });

  it('fails a listed value no longer used', () => {
    const used = scanZIndex([file('a.tsx', "const a = 'z-10';")]);
    expect(diffAgainstTable(used, ['10', '40']).unused).toEqual(['40']);
  });

  it('fails an unlisted lucide icon (negative control)', () => {
    const used = scanIcons([file('a.tsx', "import { Bell, Ghost } from 'lucide-react';")]);
    expect(diffAgainstTable(used, ['Bell']).unlisted).toEqual(['Ghost']);
  });
});

describe('the real source against the foundation tables', () => {
  const webRoot = join(__dirname, '..', '..', '..');
  const files = readSourceFiles(webRoot);
  const iconModules = readIconModules(webRoot);
  const names = (table: readonly { name: string }[]): string[] => table.map((row) => row.name);
  const none = { unlisted: [], unused: [] };

  it('lists every z-index in use and no other', () => {
    expect(
      diffAgainstTable(
        scanZIndex(files),
        LAYERS.map((layer) => layer.z),
      ),
    ).toEqual(none);
  });

  it('lists every lucide icon in use and no other', () => {
    expect(diffAgainstTable(scanIcons(iconModules), names(ICONS))).toEqual(none);
  });

  it('lists every icon size in use and no other', () => {
    expect(
      diffAgainstTable(
        scanIconSizes(files),
        ICON_SIZES.map((item) => item.size),
      ),
    ).toEqual(none);
  });

  it('draws a sample for every listed icon', () => {
    expect(names(ICONS).filter((name) => !(name in SAMPLES))).toEqual([]);
  });

  it('lists every inline svg file and no other', () => {
    expect(diffAgainstTable(scanInlineSvg(files), INLINE_SVG_FILES)).toEqual(none);
  });

  it('lists every duration, transition and animation in use and no other', () => {
    const motion = scanMotion(files);
    // No `duration-*` utility is used: a dialog's timing is its theme animation.
    expect(motion.durations).toEqual([]);
    expect(diffAgainstTable(motion.transitions, names(TRANSITIONS))).toEqual(none);
    expect(diffAgainstTable(motion.animations, names(ANIMATIONS))).toEqual(none);
    expect(motion.easings).toEqual([]);
    // The motion entry says only the tenant-facing hotsite and public booking files and the shared
    // ui/ and hotsite/ primitives guard motion with motion-reduce: (TD78 Stories 10 and 11); another
    // dashboard file never does, its checks hold without a guard.
    const tenantFacing =
      /^(?:shared\/components\/(?:ui|hotsite)\/|shells\/hotsite\/|features\/(?:booking|platform|billing)\/components\/public\/|features\/platform\/hotsite\/)/;
    expect(motion.reducedMotionGuards.filter((path) => !tenantFacing.test(path))).toEqual([]);
    expect(motion.reducedMotionGuards.length).toBeGreaterThan(0);
  });

  it('lists every `--animate-*` the theme declares and no other', () => {
    const css = readFileSync(join(__dirname, '..', '..', '..', 'app', 'globals.css'), 'utf8');
    const declared = [
      ...new Set([...css.matchAll(/--animate-([a-z-]+):/g)].map((match) => match[1] ?? '')),
    ].sort();
    expect(
      names(ANIMATIONS)
        .filter((name) => declared.includes(name.replace('animate-', '')))
        .map((name) => name.replace('animate-', ''))
        .sort(),
    ).toEqual(declared);
  });

  it('switches off every theme animation under prefers-reduced-motion, in the theme itself', () => {
    const css = readFileSync(join(__dirname, '..', '..', '..', 'app', 'globals.css'), 'utf8');
    const declared = [...css.matchAll(/^\s*--animate-([a-z-]+):[ \t]+(?!none\b)\S/gm)].map(
      (match) => match[1] ?? '',
    );
    const block = /@media \(prefers-reduced-motion: reduce\) \{\s*:root \{([^}]*)\}/.exec(css)?.[1];
    expect(block).toBeDefined();
    const off = [...(block ?? '').matchAll(/--animate-([a-z-]+):\s*none;/g)].map(
      (match) => match[1] ?? '',
    );
    expect(declared.length).toBeGreaterThan(0);
    expect([...off].sort()).toEqual([...declared].sort());
  });

  it('finds the raw palette steps feature code draws', () => {
    expect(scanPalette(files).length).toBeGreaterThan(0);
  });

  it('reads no spec, story or e2e file', () => {
    expect(files.filter((f) => /\.(spec|stories)\.tsx$|\/e2e\//.test(f.path))).toEqual([]);
  });
});
