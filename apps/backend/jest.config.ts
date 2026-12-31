import type { Config } from 'jest';
import { jestCacheDirectory } from '../../scripts/jest-cache-directory.cjs';

// Typed explicitly so the tuple ['ts-jest', options] satisfies [string, unknown]
// at both the project and top-level config sites (needed for globalSetup transform).
//
// The integration projects and the global setup compile file by file (`tsconfig.jest.json` turns
// on `isolatedModules`), so ts-jest does not keep a whole TypeScript program in the Jest process:
// about a third of the heap the integration suite retained. `tsc --noEmit` (`pnpm type-check`)
// still type-checks every file, specs included, with `tsconfig.json`. A property typed with a
// type alias or an enum reflects as `Object` there, so a TypeORM column declares its `type`
// (src/test/entity-column-types.integration.spec.ts runs under this compile).
const perFileTransform: NonNullable<Config['transform']> = {
  '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.jest.json' }],
};

// The unit project keeps the full, type-aware compile. A per-file compile emits a type-guard
// expression for every decorator-metadata reference, and Istanbul counts each as a branch that
// never takes its `Object` side: the same unit suite went from 8,695 branches (88.97%) to 15,161
// (76.84%) and failed the 80% global threshold. Integration specs feed no coverage report.
const typedTransform: NonNullable<Config['transform']> = {
  '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.json' }],
};

// The specs that hit the real storage emulator. `@google-cloud/storage` reaches
// `import('node-fetch')`, which Jest only allows under `--experimental-vm-modules`; that flag makes
// Jest retain about a third more heap and run about a third slower for every suite it covers, so
// these few specs form their own project and everything else runs without it. A spec is in this
// project when its file name contains `gcs` (scripts/integration-projects-check.cjs checks that
// every spec belongs to exactly one project, and that no spec outside it uses real storage).
// Removal trigger: when storage's request path stops importing `node-fetch` in its CommonJS build
// (see the `teeny-request` override in pnpm-workspace.yaml: dropping it alone does that only while
// storage stays on `teeny-request` ^9), drop this project and run everything without the flag.
const REAL_STORAGE_SPEC = '[^/]*gcs[^/]*\\.integration\\.spec\\.ts$';

// Jest reads `cacheDirectory` per project as well as at the top, so every inline project below
// sets it too: a project without it falls back to `<os.tmpdir()>/jest_<uid>`, a RAM-backed tmpfs
// on the development host (TD70).
const cacheDirectory = jestCacheDirectory('backend');

const config: Config = {
  rootDir: 'src',
  cacheDirectory,
  testTimeout: 60000,
  // Top-level transform enables ts-jest for globalSetup/globalTeardown TypeScript files
  transform: perFileTransform,
  collectCoverageFrom: [
    '**/*.(t|j)s',
    '!**/*.spec.ts',
    '!**/*.integration.spec.ts',
    '!**/migrations/**',
    '!**/main.ts',
    // Same category as main.ts — a side-effecting bootstrap file required before Nest/anything
    // else initialises (M17-S33), not a unit of testable logic.
    '!**/tracing.ts',
    // Same category: a standalone TypeORM CLI entry point that throws at import time if
    // required env vars are missing (M17-S27) — the testable logic it delegates to
    // (Cloud SQL Connector wiring, TD33) lives in build-data-source-options.ts,
    // cloud-sql-connector.adapter.ts, and env.validation.ts, all covered on their own.
    '!**/shared/database/data-source.ts',
  ],
  coverageDirectory: '../coverage',
  coverageReporters: ['lcov', 'text-summary'],
  coverageThreshold: {
    global: {
      statements: 85,
      branches: 80,
      functions: 85,
      lines: 85,
    },
  },
  projects: [
    {
      displayName: 'unit',
      cacheDirectory,
      moduleFileExtensions: ['js', 'json', 'ts'],
      rootDir: 'src',
      testRegex: '.*\\.spec\\.ts$',
      testPathIgnorePatterns: ['\\.integration\\.spec\\.ts$', '/migrations/'],
      transform: typedTransform,
      testEnvironment: 'node',
    },
    {
      displayName: 'integration',
      cacheDirectory,
      moduleFileExtensions: ['js', 'json', 'ts'],
      rootDir: 'src',
      testRegex: '.*\\.integration\\.spec\\.ts$',
      testPathIgnorePatterns: ['/migrations/', REAL_STORAGE_SPEC],
      transform: perFileTransform,
      testEnvironment: 'node',
      // Single container set shared across all integration test files — must run sequentially
      // to avoid concurrent Pub/Sub subscription conflicts, and to avoid races between spec files
      // that manipulate overlapping global state (e.g. an unscoped backfill-style migration
      // re-invoked mid-suite touching a fixture tenant another file just created). `maxWorkers` is
      // NOT a supported per-project option (Jest logs a validation warning and silently ignores
      // it here) — the actual serialization is enforced via the `--maxWorkers=1` CLI flag on this
      // project's own npm scripts (`test:integration:main` in package.json), the only
      // invocations that ever select this project. CI passes `--shard` to that script (TD62-S2):
      // each shard is its own runner with its own containers, serial within itself.
      globalSetup: '<rootDir>/test/integration-global-setup.ts',
      globalTeardown: '<rootDir>/test/integration-global-teardown.ts',
    },
    {
      // The real-storage specs, run with `--experimental-vm-modules` by `test:integration:gcs`. It
      // shares the global setup of `integration` (the same module path, so Jest runs it once when
      // both projects are selected, as a bare `jest` run does).
      displayName: 'integration-gcs',
      cacheDirectory,
      moduleFileExtensions: ['js', 'json', 'ts'],
      rootDir: 'src',
      testRegex: REAL_STORAGE_SPEC,
      testPathIgnorePatterns: ['/migrations/'],
      transform: perFileTransform,
      testEnvironment: 'node',
      setupFiles: ['<rootDir>/test/integration-gcs-setup.ts'],
      globalSetup: '<rootDir>/test/integration-global-setup.ts',
      globalTeardown: '<rootDir>/test/integration-global-teardown.ts',
    },
  ],
};

export default config;
