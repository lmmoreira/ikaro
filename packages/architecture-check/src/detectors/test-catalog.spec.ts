import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkTestCatalog } from './test-catalog';

const E2E_TOP = 'apps/web/e2e/top.spec.ts';
const E2E_NESTED = 'apps/web/e2e/helpers/a/nested.spec.ts';
const BACKEND = 'apps/backend/src/a.integration.spec.ts';
const BACKEND_NESTED = 'apps/backend/src/contexts/a/b.integration.spec.ts';
const BFF_TOP = 'apps/bff/src/top.component.spec.ts';
const BFF = 'apps/bff/src/features/a/a.component.spec.ts';
const JEST_SPECS = [BACKEND, BACKEND_NESTED, BFF_TOP, BFF];
const MAP_FILE = 'scripts/test-areas.json';
const DOC = 'docs/TEST_CATALOG.md';

const MAP = {
  runEverything: ['packages/**'],
  skip: ['docs/**'],
  e2eShared: ['apps/web/shared/**'],
  alwaysOnBackendChange: [BACKEND],
  areas: { booking: ['apps/web/app/*/booking/**'] },
};
const E2E_HEADER = '// @tier standard\n// @area booking\nimport x;\n';
const JEST_HEADER = '// @tier critical\nimport x;\n';

const TREE: Record<string, string> = {
  [MAP_FILE]: JSON.stringify(MAP),
  [DOC]: '# Catalog\n\n## Areas\n\n| Area | Covers |\n|---|---|\n| `booking` | x |\n',
  [E2E_TOP]: E2E_HEADER,
  [E2E_NESTED]: E2E_HEADER,
  [BACKEND]: JEST_HEADER,
  [BACKEND_NESTED]: JEST_HEADER,
  [BFF_TOP]: JEST_HEADER,
  [BFF]: JEST_HEADER,
  'apps/web/app/[slug]/booking/page.tsx': '',
  'apps/web/shared/a.ts': '',
  'packages/a/index.ts': '',
};

describe('checkTestCatalog', () => {
  const roots: string[] = [];
  afterEach(() =>
    roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })),
  );

  function check(overrides: Record<string, string | null> = {}) {
    const root = mkdtempSync(join(tmpdir(), 'test-catalog-'));
    roots.push(root);
    const tree = Object.entries({ ...TREE, ...overrides }).filter(
      (entry): entry is [string, string] => entry[1] !== null,
    );
    for (const [file, content] of tree) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), content);
    }
    return checkTestCatalog(
      root,
      tree.map(([file]) => file),
    );
  }

  const messages = (overrides: Record<string, string | null>) =>
    check(overrides).findings.map((finding) => `${finding.file}: ${finding.message}`);

  it('passes a correct tree and counts every spec', () => {
    const result = check();
    expect(result.findings).toEqual([]);
    expect(result.scannedTargets).toBe(6);
  });

  it.each([
    ['a missing header', 'import x;\n', 'exactly one "// @tier"'],
    ['a header below the first line', `import x;\n${JEST_HEADER}`, 'exactly one "// @tier"'],
    ['a duplicate tier', `// @tier critical\n${JEST_HEADER}`, 'found 2'],
    ['an empty tier', '// @tier\n', 'is not one of'],
    ['an unknown tier', '// @tier slow\n', '"@tier slow" is not one of'],
    ['an unknown tag', `${'// @tier critical'}\n// @owner me\n`, 'unknown header tag'],
    ['an area on a Jest spec', '// @tier critical\n// @area booking\n', 'only on a Playwright'],
  ])('fails %s', (_name, source, expected) => {
    for (const file of JEST_SPECS) {
      expect(messages({ [file]: source })).toEqual([
        expect.stringMatching(new RegExp(`^${file}: .*${expected}`)),
      ]);
    }
  });

  it.each([
    ['a missing tier', '// @area booking\n', 'exactly one "// @tier"'],
    ['a duplicate tier', `// @tier critical\n${E2E_HEADER}`, 'found 2'],
    ['an empty tier', '// @tier\n// @area booking\n', 'is not one of'],
    ['an unknown tier', '// @tier slow\n// @area booking\n', '"@tier slow" is not one of'],
    ['no area', '// @tier standard\n', 'non-empty "// @area'],
    ['an empty area', '// @tier standard\n// @area\n', 'non-empty "// @area'],
    ['two area lines', `// @tier standard\n// @area booking\n// @area booking\n`, 'exactly one'],
    ['an unknown area', '// @tier standard\n// @area booking, nope\n', 'unknown area "nope"'],
    ['a repeated area', '// @tier standard\n// @area booking, booking\n', 'twice'],
  ])('fails an E2E spec with %s, at both depths', (_name, source, expected) => {
    for (const file of [E2E_TOP, E2E_NESTED]) {
      expect(messages({ [file]: source })).toEqual([expect.stringContaining(expected)]);
    }
  });

  it('fails a map path that matches no file', () => {
    const map = { ...MAP, areas: { booking: [...MAP.areas.booking, 'apps/web/gone/**'] } };
    expect(messages({ [MAP_FILE]: JSON.stringify(map) })).toEqual([
      `${MAP_FILE}: "apps/web/gone/**" matches no file: fix or remove it.`,
    ]);
  });

  it('fails an area with no spec and one the catalog doc does not name', () => {
    const map = { ...MAP, areas: { ...MAP.areas, billing: MAP.areas.booking } };
    expect(messages({ [MAP_FILE]: JSON.stringify(map) })).toEqual([
      `${MAP_FILE}: area "billing" has no spec.`,
      `${DOC}: area "billing" is missing from "## Areas".`,
    ]);
  });

  it('fails a documented area the map lacks, and reads only the Areas section', () => {
    const doc = `${TREE[DOC]}| \`ghost\` | x |\n\n## Commands\n\n| \`list\` | x |\n`;
    expect(messages({ [DOC]: doc })).toEqual([`${DOC}: area "ghost" is not in ${MAP_FILE}.`]);
  });

  it('fails an unreadable map', () => {
    expect(messages({ [MAP_FILE]: '{' })).toEqual([expect.stringContaining('cannot be read')]);
  });

  it('scans nothing when there is no spec, which the runner treats as a failure', () => {
    const none = Object.fromEntries(
      [E2E_TOP, E2E_NESTED, ...JEST_SPECS].map((file) => [file, null]),
    );
    expect(check(none).scannedTargets).toBe(0);
  });
});
