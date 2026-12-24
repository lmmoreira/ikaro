import { checkCatalogCoverage, type CatalogCoveragePolicy } from '../index';
import { expectScannedTargets, expectZeroTargets, fixtureProject } from '../testing/fixtures';

const UI = 'apps/web/shared/components/ui';
const HOTSITE = 'apps/web/shared/components/hotsite';
const ENTRIES = 'apps/web/design-system/catalog/entries';
const BUTTON = `${UI}/button.tsx`;
const INPUT = `${UI}/input.tsx`;
const BASELINE_FILE = 'packages/architecture-check/catalog-coverage-baseline.json';

function entrySource(codePaths: string[]): string {
  return `export const entry = { name: 'X', codePaths: [${codePaths.map((p) => `'${p}'`).join(', ')}] };`;
}

function entryProject(entries: Record<string, string[]>) {
  return fixtureProject(
    Object.fromEntries(
      Object.entries(entries).map(([name, paths]) => [
        `/repo/${ENTRIES}/${name}.entry.ts`,
        entrySource(paths),
      ]),
    ),
  );
}

function policy(overrides: Partial<CatalogCoveragePolicy> = {}): CatalogCoveragePolicy {
  return { repositoryFiles: [BUTTON], baseline: [], exceptions: [], ...overrides };
}

const messages = (findings: { message: string }[]) => findings.map((f) => f.message);

describe('checkCatalogCoverage', () => {
  it('flags a component with no entry, naming the file and how to fix it', () => {
    const result = checkCatalogCoverage(entryProject({}), policy());

    expectScannedTargets(result, 1);
    expect(result.findings).toEqual([
      expect.objectContaining({
        rule: 'catalog-coverage',
        file: BUTTON,
        message: expect.stringContaining('no catalog entry'),
      }),
    ]);
  });

  it('accepts a component an entry covers and counts it', () => {
    const result = checkCatalogCoverage(entryProject({ button: [BUTTON] }), policy());

    expectScannedTargets(result, 1);
    expect(result.findings).toEqual([]);
  });

  it('lets one entry cover several files, including ones outside ui/', () => {
    const dialog = `${UI}/dialog.tsx`;
    const discard = 'apps/web/shared/components/DiscardChangesDialog.tsx';
    const result = checkCatalogCoverage(
      entryProject({ 'dialog-family': [dialog, `${UI}/alert-dialog.tsx`, discard] }),
      policy({ repositoryFiles: [dialog, `${UI}/alert-dialog.tsx`, discard] }),
    );

    expectScannedTargets(result, 2);
    expect(result.findings).toEqual([]);
  });

  it('judges the tenant-branded set too, and ignores specs and hotsite helpers', () => {
    const branded = `${HOTSITE}/branded-input.tsx`;
    const result = checkCatalogCoverage(
      entryProject({}),
      policy({
        repositoryFiles: [
          branded,
          `${HOTSITE}/branded-input.spec.tsx`,
          `${HOTSITE}/branded-surface-style.ts`,
          `${UI}/button.spec.tsx`,
        ],
      }),
    );

    expectScannedTargets(result, 1);
    expect(result.findings.map((f) => f.file)).toEqual([branded]);
  });

  it('reports no targets when there is no component', () => {
    expectZeroTargets(checkCatalogCoverage(entryProject({}), policy({ repositoryFiles: [] })));
  });

  describe('entries', () => {
    it('flags an entry whose component is gone', () => {
      const result = checkCatalogCoverage(entryProject({ ghost: [`${UI}/ghost.tsx`] }), policy());

      expect(result.findings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            file: `${ENTRIES}/ghost.entry.ts`,
            message: expect.stringContaining('does not exist'),
          }),
        ]),
      );
    });

    it('does not count an entry nested in a subfolder, which the catalog never reads', () => {
      const project = fixtureProject({
        [`/repo/${ENTRIES}/nested/button.entry.ts`]: entrySource([BUTTON]),
      });

      const result = checkCatalogCoverage(project, policy());

      expect(messages(result.findings)).toEqual([expect.stringContaining('no catalog entry')]);
    });

    it.each([
      ['no codePaths', `export const entry = { name: 'X' };`],
      ['a computed codePath', `const p = 'a'; export const entry = { codePaths: [p] };`],
      ['no entry export', `export const other = { codePaths: [] };`],
    ])('flags an entry the check cannot read (%s), never skips it', (_name, source) => {
      const project = fixtureProject({ [`/repo/${ENTRIES}/odd.entry.ts`]: source });

      const result = checkCatalogCoverage(project, policy());

      expect(messages(result.findings)).toEqual(
        expect.arrayContaining([expect.stringContaining('cannot read this entry')]),
      );
    });
  });

  describe('baseline', () => {
    it('accepts a baselined component without an entry', () => {
      const result = checkCatalogCoverage(entryProject({}), policy({ baseline: [BUTTON] }));

      expect(result.findings).toEqual([]);
    });

    it('fails a baseline row that now has an entry, so it only shrinks', () => {
      const result = checkCatalogCoverage(
        entryProject({ button: [BUTTON] }),
        policy({ baseline: [BUTTON] }),
      );

      expect(result.findings).toEqual([
        expect.objectContaining({
          file: BASELINE_FILE,
          message: expect.stringContaining('only shrinks'),
        }),
      ]);
    });

    it('fails a baseline row whose file is gone, one outside the scope, and a duplicate', () => {
      const result = checkCatalogCoverage(
        entryProject({}),
        policy({
          repositoryFiles: [BUTTON],
          baseline: [BUTTON, BUTTON, `${UI}/gone.tsx`, 'apps/web/shared/lib/x.ts'],
        }),
      );

      expect(messages(result.findings)).toEqual([
        expect.stringContaining('listed twice'),
        expect.stringContaining('gone.tsx'),
        expect.stringContaining('x.ts'),
      ]);
    });

    it('flags a new uncatalogued component that is not in the baseline', () => {
      const result = checkCatalogCoverage(
        entryProject({}),
        policy({ repositoryFiles: [BUTTON, INPUT], baseline: [BUTTON] }),
      );

      expect(result.findings.map((f) => f.file)).toEqual([INPUT]);
    });
  });

  describe('exceptions', () => {
    const exception = { path: BUTTON, rationale: 'r', owner: 'o', reviewBy: '2027-01-01' };

    it('accepts a reviewed exact-path exemption', () => {
      const result = checkCatalogCoverage(entryProject({}), policy({ exceptions: [exception] }));

      expect(result.findings).toEqual([]);
    });

    it.each([
      ['an empty rationale', { ...exception, rationale: ' ' }, 'rationale'],
      ['a wildcard', { ...exception, path: `${UI}/*.tsx` }, 'wildcard'],
      ['a path matching nothing', { ...exception, path: `${UI}/none.tsx` }, 'matches no component'],
    ])('rejects %s', (_name, bad, text) => {
      const result = checkCatalogCoverage(entryProject({}), policy({ exceptions: [bad] }));

      expect(messages(result.findings)).toEqual(
        expect.arrayContaining([expect.stringContaining(text)]),
      );
    });

    it('rejects a dead exemption for a component that has an entry', () => {
      const result = checkCatalogCoverage(
        entryProject({ button: [BUTTON] }),
        policy({ exceptions: [exception] }),
      );

      expect(messages(result.findings)).toEqual([expect.stringContaining('is dead')]);
    });
  });

  describe('change check', () => {
    const resolved = (changedFiles: string[], baseBaseline: string[] | null = []) => ({
      status: 'resolved' as const,
      changedFiles,
      baseBaseline,
    });
    const entries = { button: [BUTTON] };

    it('fails a covered component that changed without its entry', () => {
      const result = checkCatalogCoverage(
        entryProject(entries),
        policy({ change: resolved([BUTTON]) }),
      );

      expect(result.findings).toEqual([
        expect.objectContaining({
          file: BUTTON,
          message: expect.stringContaining(`${ENTRIES}/button.entry.ts`),
        }),
      ]);
    });

    it.each([
      ['its entry file', `${ENTRIES}/button.entry.ts`],
      ['its stories file', `${ENTRIES}/button.stories.tsx`],
    ])('accepts the change when %s changed too', (_name, file) => {
      const result = checkCatalogCoverage(
        entryProject(entries),
        policy({ change: resolved([BUTTON, file]) }),
      );

      expect(result.findings).toEqual([]);
    });

    it('does not flag a spec change, an unrelated change or a baselined component', () => {
      const result = checkCatalogCoverage(
        entryProject(entries),
        policy({
          repositoryFiles: [BUTTON, INPUT],
          baseline: [INPUT],
          change: resolved([`${UI}/button.spec.tsx`, INPUT, 'README.md'], [INPUT]),
        }),
      );

      expect(result.findings).toEqual([]);
    });

    it('fails a path added to the baseline since the base revision', () => {
      const result = checkCatalogCoverage(
        entryProject({}),
        policy({ baseline: [BUTTON], change: resolved([BASELINE_FILE], []) }),
      );

      expect(result.findings).toEqual([
        expect.objectContaining({ message: expect.stringContaining('was added to the baseline') }),
      ]);
    });

    it('lets the change that introduces the baseline file list its rows', () => {
      const result = checkCatalogCoverage(
        entryProject({}),
        policy({ baseline: [BUTTON], change: resolved([BASELINE_FILE], null) }),
      );

      expect(result.findings).toEqual([]);
    });

    it('fails closed in CI when the base cannot be resolved, and stays quiet locally', () => {
      const inCi = checkCatalogCoverage(
        entryProject(entries),
        policy({ change: { status: 'unresolved', ci: true } }),
      );
      const local = checkCatalogCoverage(
        entryProject(entries),
        policy({ change: { status: 'unresolved', ci: false } }),
      );

      expect(messages(inCi.findings)).toEqual([expect.stringContaining('fetch-depth: 0')]);
      expect(local.findings).toEqual([]);
    });
  });
});
