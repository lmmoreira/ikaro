import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expectScannedTargets, expectZeroTargets } from '../testing/fixtures';
import { checkJestCacheDirectory, type JestCacheDirectoryException } from './jest-cache-directory';

const roots: string[] = [];

const IMPORT = "import { jestCacheDirectory } from '../../scripts/jest-cache-directory.cjs';\n";

const WITH_HELPER = `import type { Config } from 'jest';
${IMPORT}
const config: Config = {
  rootDir: 'src',
  cacheDirectory: jestCacheDirectory('types'),
};

export default config;
`;

// The backend shape: a same-file const reused by the top level and every inline project.
const WITH_CONST_AND_PROJECTS = `import type { Config } from 'jest';
${IMPORT}
const cacheDirectory = jestCacheDirectory('backend');

const config: Config = {
  rootDir: 'src',
  cacheDirectory,
  projects: [
    { displayName: 'unit', cacheDirectory },
    { displayName: 'integration', cacheDirectory: jestCacheDirectory('backend') },
    '<rootDir>/other',
  ],
};

export default config;
`;

const NO_CACHE_DIRECTORY = `import type { Config } from 'jest';

const config: Config = {
  rootDir: 'src',
};

export default config;
`;

const exception: JestCacheDirectoryException = {
  path: 'apps/legacy/jest.config.ts',
  rationale: 'A generated config that cannot import the helper.',
  owner: 'architecture-check',
  reviewBy: '2027-06-01',
};

function scan(files: Record<string, string>, exceptions: JestCacheDirectoryException[] = []) {
  const root = mkdtempSync(join(tmpdir(), 'jest-cache-directory-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return checkJestCacheDirectory(root, Object.keys(files), exceptions);
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop() as string, { recursive: true, force: true });
});

describe('checkJestCacheDirectory', () => {
  it('passes a config that calls the helper inline', () => {
    const result = scan({ 'packages/types/jest.config.ts': WITH_HELPER });

    expect(result.findings).toEqual([]);
    expectScannedTargets(result, 1);
  });

  it('passes the backend shape: a same-file const used at the top and in every inline project', () => {
    const result = scan({ 'apps/backend/jest.config.ts': WITH_CONST_AND_PROJECTS });

    expect(result.findings).toEqual([]);
  });

  it('reports a config with no cacheDirectory, naming the file, the line and the helper', () => {
    const result = scan({ 'packages/types/jest.config.ts': NO_CACHE_DIRECTORY });

    expect(result.findings).toEqual([
      expect.objectContaining({
        rule: 'jest-cache-directory',
        file: 'packages/types/jest.config.ts',
        line: 3,
        message: expect.stringContaining('jestCacheDirectory'),
      }),
    ]);
    expect(result.findings[0].message).toContain('sets no cacheDirectory');
  });

  it.each([
    ['a /tmp literal', "'/tmp/jest-cache'"],
    ['os.tmpdir()', "require('node:os').tmpdir()"],
    ['process.env.TMPDIR', "process.env.TMPDIR + '/jest'"],
    ['process.env.X', 'process.env.JEST_CACHE'],
    ['a hand-built path', '`${process.env.HOME}/.cache/jest`'],
  ])('reports %s instead of the helper', (_name, value) => {
    const result = scan({
      'packages/types/jest.config.ts': WITH_HELPER.replace("jestCacheDirectory('types')", value),
    });

    expect(result.findings).toEqual([
      expect.objectContaining({
        file: 'packages/types/jest.config.ts',
        message: expect.stringContaining('something other than jestCacheDirectory(...)'),
      }),
    ]);
  });

  it('reports a const that is not initialised by the helper', () => {
    const result = scan({
      'packages/types/jest.config.ts': `${IMPORT}const cacheDirectory = '/tmp/x';
export default { cacheDirectory };
`,
    });

    expect(result.findings).toHaveLength(1);
  });

  it('reports an inline project without cacheDirectory while a sibling that has it passes', () => {
    const result = scan({
      'apps/backend/jest.config.ts': `${IMPORT}const cacheDirectory = jestCacheDirectory('backend');
export default {
  cacheDirectory,
  projects: [
    { displayName: 'unit', cacheDirectory },
    { displayName: 'integration' },
  ],
};
`,
    });

    expect(result.findings).toEqual([
      expect.objectContaining({
        file: 'apps/backend/jest.config.ts',
        message: expect.stringContaining('The "integration" project sets no cacheDirectory'),
      }),
    ]);
  });

  it('does not treat a string `projects` entry as an inline project', () => {
    const result = scan({
      'packages/types/jest.config.ts': `${IMPORT}export default {
  cacheDirectory: jestCacheDirectory('types'),
  projects: ['<rootDir>/a', '<rootDir>/b'],
};
`,
    });

    expect(result.findings).toEqual([]);
  });

  it.each([
    ['a function call', 'makeProjects()'],
    ['an imported value', 'importedProjects'],
    ['a conditional', "process.env.CI ? ['<rootDir>/a'] : makeProjects()"],
  ])('fails closed on a `projects` value that is %s', (_name, value) => {
    const result = scan({
      'packages/types/jest.config.ts': `${IMPORT}import { importedProjects } from './projects';
export default {
  cacheDirectory: jestCacheDirectory('types'),
  projects: ${value},
};
`,
    });

    expect(result.findings).toEqual([
      expect.objectContaining({
        file: 'packages/types/jest.config.ts',
        message: expect.stringContaining('not a statically readable array'),
      }),
    ]);
  });

  it('fails closed on a spread entry inside `projects`', () => {
    const result = scan({
      'packages/types/jest.config.ts': `${IMPORT}export default {
  cacheDirectory: jestCacheDirectory('types'),
  projects: [...extraProjects],
};
`,
    });

    expect(result.findings).toEqual([
      expect.objectContaining({ message: expect.stringContaining('not a statically readable') }),
    ]);
  });

  it('fails closed on a spread in the config object that could override cacheDirectory or projects', () => {
    const result = scan({
      'packages/types/jest.config.ts': `${IMPORT}export default {
  cacheDirectory: jestCacheDirectory('types'),
  ...overrides,
};
`,
    });

    expect(result.findings).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('The config spreads another object'),
      }),
    ]);
  });

  it('fails closed on a spread in an inline project object', () => {
    const result = scan({
      'apps/backend/jest.config.ts': `${IMPORT}const cacheDirectory = jestCacheDirectory('backend');
export default {
  cacheDirectory,
  projects: [{ displayName: 'unit', cacheDirectory, ...shared }],
};
`,
    });

    expect(result.findings).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('The "unit" project spreads another object'),
      }),
    ]);
  });

  it('reads a `projects` array held in a same-file const', () => {
    const result = scan({
      'packages/types/jest.config.ts': `${IMPORT}const cacheDirectory = jestCacheDirectory('types');
const projects = [{ displayName: 'a', cacheDirectory }, { displayName: 'b' }];
export default { cacheDirectory, projects };
`,
    });

    expect(result.findings).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('The "b" project sets no cacheDirectory'),
      }),
    ]);
  });

  it('reports a config that sets the helper call but does not import it', () => {
    const result = scan({
      'packages/types/jest.config.ts': `export default { cacheDirectory: jestCacheDirectory('types') };\n`,
    });

    expect(result.findings).toEqual([
      expect.objectContaining({ message: expect.stringContaining('does not import') }),
    ]);
  });

  it('accepts a CommonJS config that requires the helper', () => {
    const result = scan({
      'packages/a/jest.config.cjs': `const { jestCacheDirectory } = require('../../scripts/jest-cache-directory.cjs');
module.exports = { cacheDirectory: jestCacheDirectory('a') };
`,
    });

    expect(result.findings).toEqual([]);
    expectScannedTargets(result, 1);
  });

  it('reports a config whose export is not a readable object', () => {
    const result = scan({
      'packages/types/jest.config.ts': `${IMPORT}export default makeConfig();\n`,
    });

    expect(result.findings).toEqual([
      expect.objectContaining({ message: expect.stringContaining('statically readable') }),
    ]);
  });

  it('ignores a Jest config under node_modules', () => {
    const result = scan({
      'packages/types/jest.config.ts': WITH_HELPER,
      'node_modules/x/jest.config.js': NO_CACHE_DIRECTORY,
    });

    expect(result.findings).toEqual([]);
    expectScannedTargets(result, 1);
  });

  it('passes a config with a policy exception that names a rationale, owner and review date', () => {
    const result = scan({ 'apps/legacy/jest.config.ts': NO_CACHE_DIRECTORY }, [exception]);

    expect(result.findings).toEqual([]);
    expectScannedTargets(result, 1);
  });

  it('rejects an exception missing a field or naming a wildcard', () => {
    const missing = scan({ 'apps/legacy/jest.config.ts': NO_CACHE_DIRECTORY }, [
      { ...exception, rationale: '' },
    ]);
    const wildcard = scan({ 'apps/legacy/jest.config.ts': NO_CACHE_DIRECTORY }, [
      { ...exception, path: 'apps/*/jest.config.ts' },
    ]);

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
    const result = scan({ 'packages/types/jest.config.ts': WITH_HELPER }, [exception]);

    expect(result.findings).toEqual([
      expect.objectContaining({ message: expect.stringContaining('matches no Jest config') }),
    ]);
  });

  it('reports zero scanned targets when no Jest config exists, so the CLI fails the run', () => {
    expectZeroTargets(scan({ 'packages/types/src/a.ts': 'export {};' }));
  });
});
