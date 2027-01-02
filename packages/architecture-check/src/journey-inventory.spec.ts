import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  buildInventory,
  renderInventoryJson,
  renderInventoryMarkdown,
  type InventoryReader,
} from './journey-inventory';
import { runJourneyInventory } from './journey-inventory-cli';
import { hexColours, statusLineSignal } from './journey-inventory-scan';

const WORDS = ['minha', 'conta', 'equipe'];

function readerOf(
  files: Record<string, string>,
  reverse = false,
  outside: string[] = [],
): InventoryReader {
  const names = Object.keys(files);
  if (reverse) names.reverse();
  return {
    files: () => names,
    read: (path) => files[path],
    size: (path) => Buffer.byteLength(files[path]),
    exists: (path) =>
      outside.includes(path) ||
      names.some((name) => name === path || name.startsWith(`${path.replace(/\/$/, '')}/`)),
  };
}

function journeyDoc(status: string, table: string[], extra = ''): string {
  return [
    '# J',
    `**Status:** ${status}`,
    '**UCs covered:** UC-044, UC-045',
    extra,
    '## Pages referenced',
    '| Page | Component | Story | Status |',
    '|---|---|---|---|',
    ...table.map((state) => `| /x | \`C\` | M21-S04 | ${state} |`),
    '',
  ].join('\n');
}

const PLAN = [
  '### M21-S04 — Done story ✅ Done',
  '### M24-S01 — Open story',
  '### M24-S02 — Dropped story ❌ Cut',
].join('\n');

const SCREEN = [
  '<html><head><style>.a{color:#DC2626;background:#fff}</style></head>',
  '<body style="color:#dc2626;margin:0" data-x="1"><div style="background:#2563eb"></div>',
  '<a href="#top">top</a><a href="missing.html">m</a>',
  '<a href="https://example.com/x.html">e</a><a href="/app/route">r</a>',
  '<link rel="stylesheet" href="../../../shared/tokens.css"><link rel="stylesheet" href="local.css">',
  '<script>1</script><script src="app.js"></script>',
  '<!-- COMPONENT (GAP): ResourceList --><!-- COMPONENT: BookingPage (EXISTS) — x.tsx -->',
  '</body></html>',
].join('\n');

function tree(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    'journeys/manager/shipped.md': journeyDoc('✅ Built — M21-S04', ['✅ Done', '✅ Done']),
    'journeys/manager/prototypes/shipped/00-a.html': SCREEN,
    'journeys/manager/prototypes/shipped/index.html': '<html></html>',
    'journeys/manager/prototypes/shipped/local.css': 'a{}',
    'journeys/manager/prototypes/shipped/app.js': '1',
    'journeys/manager/prototypes/shipped/dev-notes.md':
      '## Screen 1 — List (`ResourceListPage`)\n[ok](index.html) [bad](nope.md)\n',
    'journeys/manager/planned.md': journeyDoc('Draft — M24-S01', ['❓ GAP', 'Pending']).replaceAll(
      'M21-S04',
      'M24-S01',
    ),
    'journeys/manager/prototypes/planned/00-b.html': '<html></html>',
    'journeys/staff/mystery.md': '# Mystery\n\nNothing about state here.\n',
    'journeys/staff/prototypes/mystery/00-c.html': '<html></html>',
    'journeys/customer/minha-conta.md': journeyDoc('✅ Built', ['✅ Done']),
    'journeys/customer/prototypes/minha-conta/00-d.html': '<html></html>',
    'journeys/customer/prototypes/minha-conta/equipe/00-e.html':
      '<link rel="stylesheet" href="../../../shared/customer-shell.css">',
    'journeys/manager/use-cases.md': '# UCs\n',
    'journeys/README.md': '# Index\n',
    'journeys/shared/tokens.css': ':root{}',
    'journeys/shared/customer-shell.css': '.x{}',
    'journeys/shared/hotsite.html': '<html></html>',
    'plan/M21-X.md': PLAN,
    'plan/M21-X_IMPLEMENTATION_DETAILS_IA.md': '### M24-S01 — Ignored ✅ Done',
    'td/TD50-FOO.md': '### Story 3 — A story\nSee journeys/manager/prototypes/shipped here.\n',
    'archive/td/TD72-BAR.md': '### Story 7 — Archived story\n',
    'archive/td/TD49-Z.md': '## Story 0 — A ✅ Done\n## Story 2 — B ✅ Done\n',
    'docs/ANTI_PATTERNS.md': '| row | manager/shipped.md copied |\n| other |\n',
    ...overrides,
  };
}

const build = (files: Record<string, string> = tree(), outside: string[] = []) =>
  buildInventory(readerOf(files, false, outside), WORDS);
const journey = (id: string, files?: Record<string, string>) =>
  build(files).journeys.find((entry) => entry.id === id)!;
const file = (path: string, files?: Record<string, string>) =>
  build(files).files.find((entry) => entry.path === path)!;

describe('journey status', () => {
  it('is shipped when the status line, the pages table and the stories agree', () => {
    const shipped = journey('manager/shipped');
    expect(shipped.status).toBe('shipped');
    expect(shipped.signals).toEqual({
      statusLine: 'shipped',
      pagesTable: 'shipped',
      stories: 'shipped',
    });
  });

  it('is planned when every signal that speaks says planned', () => {
    const planned = journey('manager/planned');
    expect(planned.status).toBe('planned');
    expect(planned.signals.stories).toBe('planned');
  });

  it('is unknown, with no reason to guess, when nothing speaks', () => {
    const mystery = journey('staff/mystery');
    expect(mystery.status).toBe('unknown');
    expect(mystery.statusReason).toBe('no signal speaks');
  });

  it('is unknown when the signals disagree, and says which', () => {
    const files = tree({
      'journeys/manager/shipped.md': journeyDoc('✅ Built', ['❓ GAP']),
    });
    const disagreeing = journey('manager/shipped', files);
    expect(disagreeing.status).toBe('unknown');
    expect(disagreeing.statusReason).toContain('signals disagree');
  });

  it('is unknown when one signal is itself mixed (some rows done, some not)', () => {
    const files = tree({
      'journeys/manager/shipped.md': journeyDoc('✅ Built', ['✅ Done', 'Pending']),
    });
    const mixed = journey('manager/shipped', files);
    expect(mixed.status).toBe('unknown');
    expect(mixed.statusReason).toContain('disagrees with itself');
  });

  it('counts stories from the plan, the live TD and the archive, and skips milestone snapshots', () => {
    const files = tree({
      'journeys/manager/shipped.md': journeyDoc(
        '✅ Built',
        ['✅ Done'],
        'M21-S04 TD50-S3 TD72 Story 7 TD49-S02 M24-S02 M99-S01',
      ),
    });
    const states = Object.fromEntries(
      journey('manager/shipped', files).stories.map((s) => [s.id, s.state]),
    );
    expect(states).toEqual({
      'M21-S04': 'done',
      'M24-S02': 'unresolved',
      'M99-S01': 'unresolved',
      'TD49-S02': 'done',
      'TD50-S03': 'open',
      'TD72-S07': 'done',
    });
  });

  it('is unknown, never shipped, when a signal is missing', () => {
    const files = tree({
      'journeys/manager/shipped.md':
        '# J\n**Status:** ✅ Built — M21-S04\n**UCs covered:** UC-044\n',
    });
    const missing = journey('manager/shipped', files);
    expect(missing.signals.pagesTable).toBe('none');
    expect(missing.status).toBe('unknown');
    expect(missing.statusReason).toContain('missing or unresolved evidence');
    expect(missing.manifestReady).toBe(false);
  });

  it('is unknown when a cited story cannot be resolved', () => {
    const files = tree({
      'journeys/manager/shipped.md': journeyDoc('✅ Built', ['✅ Done'], 'M21-S04 M99-S01'),
    });
    const unresolved = journey('manager/shipped', files);
    expect(unresolved.signals.stories).toBe('unresolved');
    expect(unresolved.status).toBe('unknown');
  });

  it('reads a negated completion word as planned', () => {
    expect(statusLineSignal('**Status:** Not built — M24')).toBe('planned');
    expect(statusLineSignal('**Status:** Not yet implemented')).toBe('planned');
    expect(statusLineSignal('**Status:** Built — M21')).toBe('shipped');
  });

  it('keeps a shipped journey shipped when its prototype still carries GAP markers', () => {
    const screen = file('journeys/manager/prototypes/shipped/00-a.html');
    expect(screen.status).toBe('shipped');
    expect(screen.gapMarkers).toBeGreaterThan(0);
  });
});

describe('manifest inputs', () => {
  it('extracts the use cases and flags a journey that is not manifest-ready', () => {
    expect(journey('manager/shipped').ucs).toEqual(['UC-044', 'UC-045']);
    expect(journey('manager/shipped').manifestReady).toBe(true);
    const mystery = journey('staff/mystery');
    expect(mystery.manifestReady).toBe(false);
    expect(mystery.manifestMissing).toEqual(['status', 'use cases']);
  });
});

describe('prototype file metrics', () => {
  const screen = () => file('journeys/manager/prototypes/shipped/00-a.html');

  it('counts inline styles, style blocks, scripts and colours where they paint', () => {
    expect(screen()).toMatchObject({
      inlineStyles: 2,
      styleBlocks: 1,
      scriptTags: 2,
      hexTotal: 4,
      hexDistinct: 3,
    });
  });

  it('lists shared and local assets and the component markers', () => {
    expect(screen().sharedAssets).toEqual(['journeys/shared/tokens.css']);
    expect(screen().localAssets).toEqual([
      'journeys/manager/prototypes/shipped/app.js',
      'journeys/manager/prototypes/shipped/local.css',
    ]);
    expect(screen().components).toEqual([
      { name: 'ResourceList', state: 'GAP' },
      { name: 'BookingPage', state: 'EXISTS' },
    ]);
  });

  it('maps each actor folder to its context and reports the token vocabularies it reads', () => {
    expect(screen().context).toBe('dashboard');
    expect(file('journeys/customer/prototypes/minha-conta/00-d.html').context).toBe(
      'customer-account',
    );
    const branded = file('journeys/manager/prototypes/planned/00-b.html', {
      ...tree(),
      'journeys/manager/prototypes/planned/00-b.html':
        '<i style="color:var(--ba-primary);margin:var(--x)"></i>',
    });
    expect(branded.context).toBe('dashboard');
    expect(branded.tokenVocabularies).toEqual(['--ba-*', 'semantic']);
  });

  it('is unknown when the file links an asset of another context', () => {
    const files = tree({
      'journeys/manager/prototypes/planned/00-b.html':
        '<link rel="stylesheet" href="../../../shared/customer-shell.css">',
    });
    const mixed = file('journeys/manager/prototypes/planned/00-b.html', files);
    expect(mixed.context).toBe('unknown');
    expect(mixed.contextReason).toContain('customer-account');
  });

  it('treats a shared file with no signal as prototype-only', () => {
    expect(file('journeys/shared/hotsite.html').context).toBe('prototype-only');
    expect(file('journeys/shared/hotsite.html').contextReason).toContain('tokens.css');
    const linked = file('journeys/manager/prototypes/shipped/00-a.html');
    expect(linked.sharedAssets).toContain('journeys/shared/tokens.css');
    expect(linked.context).toBe('dashboard');
  });

  it('flags a Portuguese path segment from the policy words and nothing else', () => {
    expect(
      file('journeys/customer/prototypes/minha-conta/equipe/00-e.html').portugueseSegments,
    ).toEqual(['equipe', 'minha-conta']);
    expect(file('journeys/manager/prototypes/shipped/00-a.html').portugueseSegments).toEqual([]);
    expect(journey('customer/minha-conta').portugueseSegments).toEqual(['minha-conta']);
    const contact = file('journeys/manager/prototypes/shipped/contact-form.html', {
      ...tree(),
      'journeys/manager/prototypes/shipped/contact-form.html': '<html></html>',
    });
    expect(contact.portugueseSegments).toEqual([]);
  });

  it('flags a broken relative link and ignores anchors, absolute URLs, routes and existing files', () => {
    expect(screen().brokenLinks).toEqual(['missing.html']);
  });

  it('counts colours with an alpha channel, expanded the same way', () => {
    expect(hexColours('<i style="box-shadow:0 0 #0002;color:#11223344;fill:#FFF"></i>')).toEqual([
      '#00000022',
      '#11223344',
      '#ffffff',
    ]);
  });

  it('does not flag a link to a repository file outside the walked roots', () => {
    const link = 'journeys/manager/prototypes/shipped/outside.html';
    const files = { ...tree(), [link]: '<a href="../../../../docs/x.md">x</a>' };
    expect(build(files, ['docs/x.md']).files.find((e) => e.path === link)!.brokenLinks).toEqual([]);
    expect(build(files).files.find((e) => e.path === link)!.brokenLinks).toEqual([
      '../../../../docs/x.md',
    ]);
  });

  it('flags a broken markdown link in dev-notes and reports its screen components', () => {
    const folder = build().folders.find((entry) => entry.name === 'shipped')!;
    expect(folder.brokenLinks).toEqual(['nope.md']);
    expect(folder.devNotesComponents).toEqual(['ResourceListPage']);
    expect(folder).toMatchObject({
      hasDevNotes: true,
      hasIndex: true,
      htmlFiles: 2,
      journey: 'manager/shipped',
    });
    expect(folder.otherFiles).toEqual({ css: 1, js: 1, md: 1 });
  });
});

describe('completeness', () => {
  it('lists every prototype html file once and keeps shared html apart', () => {
    const inventory = build();
    const prototypes = inventory.files.filter((entry) => entry.kind === 'prototype-html');
    expect(prototypes.map((entry) => entry.path)).toHaveLength(
      Object.keys(tree()).filter((path) => /\/prototypes\/.+\.html$/.test(path)).length,
    );
    expect(new Set(prototypes.map((entry) => entry.path)).size).toBe(prototypes.length);
    expect(inventory.totals).toMatchObject({ prototypeHtml: 6, sharedHtml: 1, folders: 4 });
  });

  it('gives a folder with no matching journey a null journey and unknown status', () => {
    const orphan = file('journeys/manager/prototypes/orphan/00.html', {
      ...tree(),
      'journeys/manager/prototypes/orphan/00.html': '<html></html>',
    });
    expect(orphan).toMatchObject({ journey: null, status: 'unknown' });
  });

  it('gives a journey the one folder only it mentions, when the slug differs', () => {
    const files = tree({
      'journeys/guest/submit.md': journeyDoc('✅ Built', ['✅ Done'], 'see prototypes/lead-form'),
      'journeys/guest/prototypes/lead-form/00.html': '<html></html>',
    });
    expect(journey('guest/submit', files).prototypeFolders).toEqual(['lead-form']);
    expect(build(files).folders.find((f) => f.name === 'lead-form')!.journey).toBe('guest/submit');
    const shared = {
      ...files,
      'journeys/guest/other.md': journeyDoc('✅ Built', ['✅ Done'], 'see prototypes/lead-form'),
    };
    expect(journey('guest/submit', shared).prototypeFolders).toEqual([]);
  });
});

describe('prototype ownership', () => {
  it('ignores a mention that names another actor', () => {
    const files = tree({
      'journeys/customer/x.md': journeyDoc('✅ Built', ['✅ Done'], 'see guest/prototypes/flow'),
      'journeys/customer/prototypes/flow/00.html': '<html></html>',
      'journeys/guest/prototypes/flow/00.html': '<html></html>',
    });
    expect(journey('customer/x', files).prototypeFolders).toEqual([]);
  });

  it('gives the exact-slug journey a folder before a journey that only mentions it', () => {
    const files = tree({
      'journeys/manager/a.md': journeyDoc('✅ Built', ['✅ Done'], 'see prototypes/b'),
      'journeys/manager/b.md': journeyDoc('✅ Built', ['✅ Done']),
      'journeys/manager/prototypes/b/00.html': '<html></html>',
    });
    expect(journey('manager/a', files).prototypeFolders).toEqual([]);
    expect(journey('manager/b', files).prototypeFolders).toEqual(['b']);
  });
});

describe('web components', () => {
  const web = {
    'apps/web/shared/components/ui/Button.tsx': 'export const Button = 1;',
    'apps/web/shared/components/ui/Button.spec.tsx': 'x',
    'apps/web/features/a/components/Card.tsx': 'export const Card = 1;',
    'apps/web/features/a/components/Solo.tsx': 'export const Solo = 1;',
    'apps/web/features/a/components/Own.tsx':
      "import { Card } from './Card';\nimport { Solo } from '@/features/a/components/Solo';",
    'apps/web/features/b/components/Use.tsx':
      "import { Card } from '@/features/a/components/Card';",
    'apps/web/shells/dashboard/components/Shell.tsx':
      "import { Card } from '../../../features/a/components/Card';",
    'apps/web/features/b/components/Use.spec.tsx':
      "import { Solo } from '@/features/a/components/Solo';",
  };

  it('lists ui primitives without specs', () => {
    expect(build({ ...tree(), ...web }).ui).toEqual(['apps/web/shared/components/ui/Button.tsx']);
  });

  it('lists a component imported from two or more groups, with a relative import resolved', () => {
    const { crossFeatureComponents } = build({ ...tree(), ...web });
    expect(crossFeatureComponents).toEqual([
      {
        path: 'apps/web/features/a/components/Card.tsx',
        owner: 'features/a',
        importers: ['features/a', 'features/b', 'shells/dashboard'],
      },
    ]);
  });
});

describe('citations', () => {
  it('lists the td lines and anti-pattern rows that name a journey document or prototype folder', () => {
    expect(journey('manager/shipped').citations).toEqual([
      { file: 'docs/ANTI_PATTERNS.md', line: 1 },
      { file: 'td/TD50-FOO.md', line: 2 },
    ]);
    expect(journey('manager/planned').citations).toEqual([]);
  });

  it('counts a prototype folder slug with no actor in front, never a bare word or another actor', () => {
    const files = tree({
      'td/TD51-X.md': [
        'unqualified prototypes/shipped here',
        'other actor guest/prototypes/shipped here',
        'a bare shipped word and features/x/shipped/ path',
      ].join('\n'),
    });
    expect(journey('manager/shipped', files).citations).toContainEqual({
      file: 'td/TD51-X.md',
      line: 1,
    });
    const lines = journey('manager/shipped', files).citations.filter(
      (c) => c.file === 'td/TD51-X.md',
    );
    expect(lines).toEqual([{ file: 'td/TD51-X.md', line: 1 }]);
  });
});

describe('determinism', () => {
  it('renders identical json and markdown whatever order the reader lists files in', () => {
    const first = build();
    const second = buildInventory(readerOf(tree(), true), WORDS);
    expect(renderInventoryJson(second)).toBe(renderInventoryJson(first));
    expect(renderInventoryMarkdown(second)).toBe(renderInventoryMarkdown(first));
  });

  it('writes no date, commit or absolute path', () => {
    const output = renderInventoryJson(build()) + renderInventoryMarkdown(build());
    expect(output).not.toMatch(/\b20\d\d-\d\d-\d\d\b|\/tmp\/|\/home\//);
  });

  it('renders the summary sections the later stories read', () => {
    const markdown = renderInventoryMarkdown(build());
    expect(markdown).toContain('### shipped (2)');
    expect(markdown).toContain('| manager/planned |');
    expect(markdown).toContain('## Portuguese path segments');
    expect(markdown).toContain('| Colour | Occurrences |');
  });
});

describe('runJourneyInventory', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  function repo(files: Record<string, string>): string {
    const root = mkdtempSync(join(tmpdir(), 'journey-inventory-'));
    roots.push(root);
    const all = {
      'packages/architecture-check/architecture-policy.json': JSON.stringify({
        englishNames: { portugueseWords: WORDS },
      }),
      ...files,
    };
    for (const [path, content] of Object.entries(all)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
    return root;
  }

  function run(root: string, ...argv: string[]) {
    let out = '';
    let err = '';
    const code = runJourneyInventory(argv, root, {
      stdout: (text) => (out += text),
      stderr: (text) => (err += text),
    });
    return { code, out, err };
  }

  const files = { ...tree(), 'apps/web/app/page.tsx': 'export {};' };

  it('writes both files from the working tree and a second run changes nothing', () => {
    const root = repo(files);
    expect(run(root).code).toBe(0);
    const json = readFileSync(join(root, 'docs/design-system/inventory.json'), 'utf8');
    const markdown = readFileSync(join(root, 'docs/design-system/inventory.md'), 'utf8');
    expect(JSON.parse(json).totals.prototypeHtml).toBe(6);
    expect(run(root).code).toBe(0);
    expect(readFileSync(join(root, 'docs/design-system/inventory.json'), 'utf8')).toBe(json);
    expect(readFileSync(join(root, 'docs/design-system/inventory.md'), 'utf8')).toBe(markdown);
  });

  it('prints the json with --stdout and honours --out-dir', () => {
    const root = repo(files);
    expect(JSON.parse(run(root, '--stdout').out).totals.folders).toBe(4);
    expect(run(root, '--out-dir', 'out').code).toBe(0);
    expect(readFileSync(join(root, 'out/inventory.md'), 'utf8')).toContain('# Journey inventory');
  });

  it('reports an unreadable tree as an input error', () => {
    const result = run(repo({ journeys: 'not a folder' }));
    expect(result.code).toBe(2);
    expect(result.err).not.toBe('');
  });

  it('fails on an unknown flag', () => {
    const result = run(repo(files), '--bogus');
    expect(result.code).toBe(2);
    expect(result.err).toContain('usage: journey-inventory');
  });

  it('refuses to write an empty inventory', () => {
    const result = run(repo({ 'apps/web/app/page.tsx': 'export {};' }));
    expect(result.code).toBe(2);
    expect(result.err).toContain('refusing to write an empty inventory');
  });
});

describe('legacy prototype folders of renamed journeys', () => {
  it('stay owned by the renamed journey, even when another journey mentions them too', () => {
    const files = tree({
      'journeys/manager/team.md': journeyDoc('✅ Built', ['✅ Done']),
      'journeys/manager/other.md': 'See prototypes/equipe and prototypes/team.\n',
      'journeys/manager/prototypes/equipe/00-a.html': SCREEN,
    });
    const journeys = buildInventory(readerOf(files), WORDS).journeys;
    const owned = (id: string) => journeys.find((item) => item.id === id)?.prototypeFolders;
    expect(owned('manager/team')).toEqual(['equipe']);
    expect(owned('manager/other')).toEqual([]);
  });
});
