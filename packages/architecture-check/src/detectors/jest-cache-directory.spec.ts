import { join, resolve } from 'node:path';
import { expectScannedTargets, expectZeroTargets } from '../testing/fixtures';
import {
  checkJestCacheDirectory,
  showConfigArgs,
  type JestCacheDirectoryException,
  type ResolvedJestProject,
  type ShowConfigRunner,
} from './jest-cache-directory';

const { jestCacheRoot, jestCacheDirectory } = jest.requireActual<{
  jestCacheRoot: () => string;
  jestCacheDirectory: (name: string) => string;
}>('../../../../scripts/jest-cache-directory.cjs');

const REPO_ROOT = resolve(__dirname, '../../../..');
const OUTSIDE = '/tmp/jest_1x2y3z';

const exception: JestCacheDirectoryException = {
  path: 'apps/legacy/jest.config.ts',
  rationale: 'A generated config that cannot import the helper.',
  owner: 'architecture-check',
  reviewBy: '2027-06-01',
};

// A fake `jest --showConfig`: the effective projects each config resolves to.
function runnerFor(byFile: Record<string, ResolvedJestProject[] | Error>): ShowConfigRunner {
  return (_rootDir, file) => {
    const result = byFile[file];
    if (!result) throw new Error(`no fixture for ${file}`);
    if (result instanceof Error) throw result;
    return result;
  };
}

const ok = (name: string): ResolvedJestProject => ({
  name: '#1',
  cacheDirectory: jestCacheDirectory(name),
});

function scan(
  byFile: Record<string, ResolvedJestProject[] | Error>,
  exceptions: JestCacheDirectoryException[] = [],
) {
  return checkJestCacheDirectory('/repo', Object.keys(byFile), exceptions, runnerFor(byFile));
}

describe('checkJestCacheDirectory', () => {
  it('passes a config whose project resolves under the helper base', () => {
    const result = scan({ 'packages/types/jest.config.ts': [ok('types')] });

    expect(result.findings).toEqual([]);
    expectScannedTargets(result, 1);
  });

  it('passes every project of a multi-project config when each resolves under the base', () => {
    const result = scan({
      'apps/backend/jest.config.ts': [
        { name: '"unit"', cacheDirectory: jestCacheDirectory('backend') },
        { name: '"integration"', cacheDirectory: jestCacheDirectory('backend') },
      ],
    });

    expect(result.findings).toEqual([]);
  });

  it.each([
    ['Jest default under os.tmpdir()', OUTSIDE],
    ['a hand-built path', '/home/leonardo/.cache/jest'],
    ['a sibling of the base that shares its prefix', `${jestCacheRoot()}-other/jest/types`],
    ['the base itself, not a package folder under jest/', join(jestCacheRoot(), 'jest-x')],
    ['an empty path', ''],
  ])('reports a config that resolves to %s, naming the file, project and path', (_name, path) => {
    const result = scan({
      'packages/types/jest.config.ts': [{ name: '#1', cacheDirectory: path }],
    });

    expect(result.findings).toEqual([
      expect.objectContaining({
        rule: 'jest-cache-directory',
        file: 'packages/types/jest.config.ts',
        line: 1,
        message: expect.stringContaining('The #1 project resolves cacheDirectory to'),
      }),
    ]);
    expect(result.findings[0].message).toContain('jestCacheDirectory');
  });

  it('reports only the project that resolves outside the base while its sibling passes', () => {
    const result = scan({
      'apps/backend/jest.config.ts': [
        { name: '"unit"', cacheDirectory: jestCacheDirectory('backend') },
        { name: '"integration"', cacheDirectory: OUTSIDE },
      ],
    });

    expect(result.findings).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('The "integration" project resolves cacheDirectory'),
      }),
    ]);
  });

  it('fails closed when Jest cannot resolve the config', () => {
    const result = scan({
      'packages/types/jest.config.ts': new Error('Command failed: jest --showConfig\nboom'),
    });

    expect(result.findings).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('Jest could not resolve this config (Command failed'),
      }),
    ]);
  });

  it('fails closed when Jest resolves no project', () => {
    const result = scan({ 'packages/types/jest.config.ts': [] });

    expect(result.findings).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('Jest resolved no project from this config'),
      }),
    ]);
  });

  it('ignores a Jest config under node_modules', () => {
    const result = scan({
      'packages/types/jest.config.ts': [ok('types')],
      'node_modules/x/jest.config.js': [{ name: '#1', cacheDirectory: OUTSIDE }],
    });

    expect(result.findings).toEqual([]);
    expectScannedTargets(result, 1);
  });

  it('skips a config with a policy exception that names a rationale, owner and review date', () => {
    const result = scan(
      { 'apps/legacy/jest.config.ts': [{ name: '#1', cacheDirectory: OUTSIDE }] },
      [exception],
    );

    expect(result.findings).toEqual([]);
    expectScannedTargets(result, 1);
  });

  it('rejects an exception missing a field or naming a wildcard', () => {
    const legacy = { 'apps/legacy/jest.config.ts': [ok('legacy')] };
    const missing = scan(legacy, [{ ...exception, rationale: '' }]);
    const wildcard = scan(legacy, [{ ...exception, path: 'apps/*/jest.config.ts' }]);

    expect(missing.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ message: expect.stringContaining('"rationale"') }),
      ]),
    );
    expect(wildcard.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ message: expect.stringContaining('not a wildcard') }),
      ]),
    );
  });

  it('reports an exception that matches no Jest config', () => {
    const result = scan({ 'packages/types/jest.config.ts': [ok('types')] }, [exception]);

    expect(result.findings).toEqual([
      expect.objectContaining({ message: expect.stringContaining('matches no Jest config') }),
    ]);
  });

  it('reports zero scanned targets when no Jest config exists, so the CLI fails the run', () => {
    expectZeroTargets(checkJestCacheDirectory('/repo', ['packages/types/src/a.ts'], []));
  });

  it('names the config file explicitly, so two configs in one folder are told apart', () => {
    expect(showConfigArgs('apps/web/jest.config.ts')).toEqual([
      'exec',
      'jest',
      '--showConfig',
      '--config',
      'jest.config.ts',
    ]);
    expect(showConfigArgs('apps/web/jest.integration.config.cjs')).not.toEqual(
      showConfigArgs('apps/web/jest.config.ts'),
    );
  });

  // The default runner, against real Jest and a real config of this repository: whatever way a
  // config is written, this is the value Jest would use.
  it('resolves a real repository config through jest --showConfig', () => {
    const result = checkJestCacheDirectory(REPO_ROOT, ['packages/types/jest.config.ts'], []);

    expect(result.findings).toEqual([]);
    expectScannedTargets(result, 1);
  });
});
