'use strict';

// Specs of scripts/heavy-lock-guard.cjs, of the two Jest setups and of the Playwright global setup that
// call it (TD82). These cases start the real runner of each app, so they need the workspace packages built
// (`pnpm build:test-deps`).

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { assertHeavyLockOwned } = require('./heavy-lock-guard.cjs');

const repo = path.resolve(__dirname, '..');
const lockDir = fs.mkdtempSync(path.join(os.tmpdir(), 'heavy-lock-guard-'));
test.after(() => fs.rmSync(lockDir, { recursive: true, force: true }));

// A developer machine with no lock held, whatever the environment this spec itself runs in.
const local = { ...process.env, IKARO_LOCK_DIR: lockDir };
delete local.GITHUB_ACTIONS;
delete local.CI;

test('refuses outside the lock, naming local:int', () => {
  assert.throws(() => assertHeavyLockOwned(local), /pnpm local:int backend <path>/);
  assert.throws(() => assertHeavyLockOwned({ ...local, CI: 'true' }), /local:int/);
  assert.throws(() => assertHeavyLockOwned({ ...local, GITHUB_ACTIONS: 'false' }), /local:int/);
});

test('passes on GitHub Actions', () => {
  assert.doesNotThrow(() => assertHeavyLockOwned({ ...local, GITHUB_ACTIONS: 'true' }));
});

test('passes under the lock', () => {
  const guard = JSON.stringify(path.join(__dirname, 'heavy-lock-guard.cjs'));
  const result = spawnSync(
    'bash',
    [
      path.join(__dirname, 'heavy-lock.sh'),
      'spec',
      process.execPath,
      '-e',
      `require(${guard}).assertHeavyLockOwned()`,
    ],
    { env: local, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, result.stderr);
});

const jest = (app, args) => {
  const result = spawnSync('pnpm', ['exec', 'jest', ...args], {
    cwd: path.join(repo, 'apps', app),
    env: local,
    encoding: 'utf8',
    timeout: 240000,
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
};

test('Jest: a backend integration spec is refused in the global setup, before any container', () => {
  const result = jest('backend', [
    'src/test/entity-column-types.integration.spec.ts',
    '--selectProjects',
    'integration',
  ]);
  assert.notEqual(result.status, 0);
  assert.match(result.output, /Got error running globalSetup[\s\S]*pnpm local:int/);
});

test('Jest: BFF component specs are refused, app.module included; unit specs run', () => {
  for (const spec of ['src/app.module.component.spec.ts', 'src/features/.*component\\.spec\\.ts']) {
    const result = jest('bff', [spec]);
    assert.notEqual(result.status, 0, spec);
    assert.match(result.output, /do not run directly/, spec);
    assert.match(result.output, /Tests:\s+0 total/, spec);
  }
  const unit = jest('bff', ['src/features/.*mapper\\.spec\\.ts']);
  assert.equal(unit.status, 0, unit.output);
});

const playwright = (args) => {
  const result = spawnSync('pnpm', ['exec', 'playwright', 'test', ...args], {
    cwd: path.join(repo, 'apps', 'web'),
    env: local,
    encoding: 'utf8',
    timeout: 240000,
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
};

test('the Playwright global setup refuses with its own message and passes on GitHub Actions', () => {
  const setup = require('../apps/web/e2e/global-setup.cjs');
  const saved = { ...process.env };
  try {
    delete process.env.GITHUB_ACTIONS;
    process.env.IKARO_LOCK_DIR = lockDir;
    assert.throws(() => setup(), /pnpm local:e2e/);
    process.env.GITHUB_ACTIONS = 'true';
    assert.doesNotThrow(() => setup());
  } finally {
    process.env = saved;
  }
});

test('Playwright: a direct run is refused before any test, also through a config outside the repo', () => {
  const config = path.join(lockDir, 'override.config.ts');
  const web = path.join(repo, 'apps', 'web');
  fs.writeFileSync(
    config,
    [
      `import base from ${JSON.stringify(path.join(web, 'playwright.config'))};`,
      `export default { ...base, testDir: ${JSON.stringify(path.join(web, 'e2e'))} };`,
      '',
    ].join('\n'),
  );
  for (const args of [
    ['e2e/not-found.spec.ts', '--reporter=list'],
    ['--config', config, 'not-found', '--reporter=list'],
  ]) {
    const result = playwright(args);
    assert.notEqual(result.status, 0, args.join(' '));
    assert.match(result.output, /does not run directly/, args.join(' '));
    assert.doesNotMatch(result.output, /\d+ (passed|failed)/);
  }
});
