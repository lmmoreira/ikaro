'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readMap, select } = require('./test-select.cjs');

const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(__dirname, 'test-select.cjs');

const E2E_TOP = 'apps/web/e2e/top.spec.ts';
const E2E_NESTED = 'apps/web/e2e/helpers/billing/nested.spec.ts';
const E2E_CRITICAL = 'apps/web/e2e/critical.spec.ts';
const BACKEND_SPEC = 'apps/backend/src/contexts/a/a.integration.spec.ts';
const DISK_SPEC = 'apps/backend/src/test/disk.integration.spec.ts';
const DISK_SPEC_2 = 'apps/backend/src/test/other-disk.integration.spec.ts';
const BFF_SPEC = 'apps/bff/src/features/a/a.component.spec.ts';
const ALL_E2E = [E2E_CRITICAL, E2E_NESTED, E2E_TOP];

const MAP = {
  criticalLimit: { e2e: 1, backend: 0, bff: 0 },
  runEverything: [
    'packages/**',
    'apps/**/migrations/**',
    'apps/backend/src/shared/database/seed*',
    'pnpm-lock.yaml',
    '.github/**',
    'apps/*/jest.config.ts',
    'docs/run-everything.md',
    'apps/web/app/booking/layout.tsx',
  ],
  skip: ['docs/**'],
  noTestReads: ['tools/**', 'packages/tooling/**'],
  e2eRunEverything: ['apps/web/app/[slug]/**', 'apps/web/e2e/helpers/**', 'docker/**'],
  alwaysOnBackendChange: [DISK_SPEC, DISK_SPEC_2],
  areas: {
    booking: ['apps/web/app/booking/**', 'apps/web/shared/overlap.ts', 'packages/types/**'],
    billing: ['apps/web/app/billing/**'],
  },
};

function write(root, file, content = '') {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), content);
}

function fixture(t, { map = MAP } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'test-select-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'scripts/test-areas.json', typeof map === 'string' ? map : JSON.stringify(map));
  write(root, E2E_TOP, '// @tier standard\n// @area booking\n');
  write(root, E2E_NESTED, '// @tier standard\n// @area billing\n');
  write(root, E2E_CRITICAL, '// @tier critical\n// @area billing\n');
  for (const file of [BACKEND_SPEC, DISK_SPEC, DISK_SPEC_2, BFF_SPEC]) {
    write(root, file, '// @tier standard\n');
  }
  for (const app of ['backend', 'bff']) {
    write(root, `apps/${app}/node_modules/.bin/jest`, FAKE_JEST);
    fs.chmodSync(path.join(root, `apps/${app}/node_modules/.bin/jest`), 0o755);
  }
  for (const file of [
    'apps/web/app/booking/page.tsx',
    'apps/web/app/booking/layout.tsx',
    'apps/web/app/billing/page.tsx',
    'apps/web/shared/overlap.ts',
    'apps/web/other/thing.ts',
    'apps/backend/src/contexts/a/a.ts',
    'apps/backend/src/contexts/a/template.json',
    'apps/backend/src/contexts/a/a.spec.ts',
    'apps/bff/src/features/a/a.ts',
    'docs/a.md',
    'docs/run-everything.md',
  ]) {
    write(root, file);
  }
  return root;
}

// Stands in for each app's Jest: records how it was called and answers what the test wrote.
const FAKE_JEST = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../../..');
const call = [path.basename(process.cwd()), process.argv.slice(2)];
fs.appendFileSync(path.join(root, 'jest-calls.jsonl'), JSON.stringify(call) + '\\n');
const reply = path.join(root, 'jest-reply.json');
const { fail, found = [] } = fs.existsSync(reply) ? JSON.parse(fs.readFileSync(reply)) : {};
if (fail) {
  console.error('jest failed');
  process.exit(1);
}
console.log(JSON.stringify(found.map((file) => path.join(root, file))));
`;

function spawnCli(cwd, args) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
}

function run(root, changed, flags = []) {
  const result = spawnCli(root, ['select', ...flags, '--', ...changed]);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function fails(root, changed, message) {
  const result = spawnCli(root, ['select', ...changed]);
  assert.equal(result.status, 1, result.stdout);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, message);
}

function jestCalls(root) {
  const log = path.join(root, 'jest-calls.jsonl');
  if (!fs.existsSync(log)) return [];
  return fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse);
}

test('one area selects only its specs, several areas select the union', (t) => {
  const root = fixture(t);
  assert.deepEqual(run(root, ['apps/web/app/booking/page.tsx']).e2e, {
    all: null,
    specs: [E2E_TOP],
  });
  assert.deepEqual(
    run(root, ['apps/web/app/booking/page.tsx', 'apps/web/app/billing/page.tsx']).e2e.specs,
    ALL_E2E,
  );
});

test('shared, package, unmapped and deleted paths select only the areas that name them', (t) => {
  const root = fixture(t);
  const specs = (file) => run(root, [file], ['--include-critical']).e2e;
  for (const file of ['apps/web/other/thing.ts', 'apps/web/shared/other.ts', 'pnpm-lock.yaml']) {
    assert.deepEqual(specs(file), { all: null, specs: [E2E_CRITICAL] }, file);
  }
  for (const file of ['apps/web/shared/overlap.ts', 'packages/types/src/a.ts']) {
    assert.deepEqual(specs(file).specs, [E2E_CRITICAL, E2E_TOP], file);
  }
  assert.deepEqual(specs('apps/web/app/booking/gone.tsx').specs, [E2E_CRITICAL, E2E_TOP]);
});

test('each public page and harness path selects every E2E spec, deleted ones too', (t) => {
  const root = fixture(t);
  for (const file of [
    'apps/web/app/[slug]/page.tsx',
    'apps/web/app/[slug]/gone.tsx',
    'apps/web/e2e/helpers/auth.ts',
    'docker/docker-compose.yml',
  ]) {
    const { e2e } = run(root, [file]);
    assert.ok(e2e.all, file);
    assert.deepEqual(e2e.specs, ALL_E2E);
  }
  assert.equal(run(root, ['apps/web/app/s/page.tsx']).e2e.all, null);
});

test('a path no test reads selects nothing, even inside a run-everything folder', (t) => {
  for (const suite of Object.values(run(fixture(t), ['packages/tooling/src/a.ts', 'tools/x']))) {
    assert.deepEqual(suite, { all: null, specs: [] });
  }
});

test('a run-everything path selects every integration and component spec', (t) => {
  const result = run(fixture(t), ['apps/web/app/booking/layout.tsx']);
  assert.ok(result.backend.all);
  assert.ok(result.bff.all);
  assert.deepEqual(result.e2e, { all: null, specs: [E2E_TOP] });
});

test('a skipped path selects nothing and does not hide a run-everything path', (t) => {
  const root = fixture(t);
  for (const suite of Object.values(run(root, ['docs/a.md']))) {
    assert.deepEqual(suite, { all: null, specs: [] });
  }
  assert.ok(run(root, ['docs/run-everything.md']).backend.all);
  assert.ok(run(root, ['docs/a.md', 'pnpm-lock.yaml']).bff.all);
});

test('each run-everything trigger selects every integration and component spec', (t) => {
  const root = fixture(t);
  for (const file of [
    'apps/backend/src/contexts/a/migrations/1-a.ts',
    'apps/backend/src/shared/database/seed.ts',
    'packages/types/src/a.ts',
    'pnpm-lock.yaml',
    '.github/workflows/app-tests.yml',
    'apps/bff/jest.config.ts',
    'docker/unknown.yml',
  ]) {
    const { backend, bff } = run(root, [file]);
    for (const suite of [backend, bff]) {
      assert.ok(suite.all, file);
      assert.ok(suite.specs.length, file);
    }
  }
});

test('a deleted or renamed source and a non-TypeScript file cannot be traced', (t) => {
  const root = fixture(t);
  assert.ok(run(root, ['apps/backend/src/contexts/a/gone.ts']).backend.all);
  assert.ok(run(root, ['apps/bff/src/features/a/gone.ts']).bff.all);
  const renamed = ['apps/backend/src/contexts/a/old.ts', 'apps/backend/src/contexts/a/a.ts'];
  assert.ok(run(root, renamed).backend.all);
  assert.ok(run(root, ['apps/backend/src/contexts/a/template.json']).backend.all);
  write(root, 'apps/bff/src/features/a/template.json');
  assert.ok(run(root, ['apps/bff/src/features/a/template.json']).bff.all);
  assert.equal(run(root, ['apps/backend/src/contexts/a/gone.ts']).bff.all, null);
});

test('a changed spec is selected even when skipped, and a deleted one selects nothing', (t) => {
  const root = fixture(t, { map: { ...MAP, skip: ['apps/**'] } });
  assert.deepEqual(run(root, [E2E_TOP]).e2e.specs, [E2E_TOP]);
  assert.deepEqual(run(root, [BFF_SPEC]).bff.specs, [BFF_SPEC]);
  assert.deepEqual(run(root, ['apps/web/e2e/deleted.spec.ts']).e2e, { all: null, specs: [] });
});

test('--include-critical adds the critical set', (t) => {
  const root = fixture(t);
  const { e2e } = run(root, ['docs/a.md'], ['--include-critical']);
  assert.deepEqual(e2e.specs, [E2E_CRITICAL]);
});

test('backend source changes trace imports and add the specs that read files', (t) => {
  const root = fixture(t);
  write(
    root,
    'jest-reply.json',
    JSON.stringify({ found: [BACKEND_SPEC, 'apps/backend/src/contexts/a/a.spec.ts'] }),
  );
  const { backend } = run(root, ['apps/backend/src/contexts/a/a.ts']);
  assert.deepEqual(jestCalls(root), [
    [
      'backend',
      [
        '--selectProjects',
        'integration',
        'integration-gcs',
        '--listTests',
        '--json',
        '--findRelatedTests',
        'src/contexts/a/a.ts',
      ],
    ],
  ]);
  assert.deepEqual(backend.specs, [BACKEND_SPEC, DISK_SPEC, DISK_SPEC_2]);
  const unitOnly = run(root, ['apps/backend/src/contexts/a/a.spec.ts']);
  assert.deepEqual(unitOnly.backend.specs, []);
  assert.deepEqual(unitOnly.e2e, { all: null, specs: [] });
});

test('zero related specs is a result; a failing Jest run is an error', (t) => {
  const root = fixture(t);
  assert.deepEqual(run(root, ['apps/bff/src/features/a/a.ts']).bff, { all: null, specs: [] });
  write(root, 'jest-reply.json', JSON.stringify({ fail: true }));
  fails(root, ['apps/bff/src/features/a/a.ts'], /jest failed/);
});

test('an unreadable or malformed map and an invalid header are errors', (t) => {
  fails(fixture(t, { map: '{' }), ['docs/a.md'], /cannot be read/);
  fails(fixture(t, { map: { ...MAP, skip: [] } }), ['docs/a.md'], /"skip"/);
  fails(fixture(t, { map: { ...MAP, areas: {} } }), ['docs/a.md'], /no areas/);
  for (const criticalLimit of [undefined, { e2e: 1 }, { e2e: 1, backend: -1, bff: 0 }]) {
    const map = { ...MAP, criticalLimit };
    fails(fixture(t, { map }), ['docs/a.md'], /criticalLimit/);
  }
  const root = fixture(t);
  write(root, E2E_NESTED, 'import x from "y";\n');
  fails(root, ['docs/a.md'], /nested\.spec\.ts: needs exactly one/);
});

test('specs of every suite are found at the top level and in subfolders', (t) => {
  const root = fixture(t);
  const more = ['apps/backend/src/top.integration.spec.ts', 'apps/bff/src/top.component.spec.ts'];
  for (const file of more) write(root, file, '// @tier standard\n');
  const files = spawnCli(root, ['list']).stdout.trim().split('\n');
  assert.deepEqual(
    files,
    [BACKEND_SPEC, DISK_SPEC, DISK_SPEC_2, BFF_SPEC, ...more, ...ALL_E2E].sort(),
  );
});

const noRelated = () => [];

test('the command line lists by tier and by area with exact membership', (t) => {
  const root = fixture(t);
  const list = (...args) =>
    spawnCli(root, ['list', ...args])
      .stdout.trim()
      .split('\n');
  assert.deepEqual(list('--tier', 'critical'), [E2E_CRITICAL]);
  assert.deepEqual(list('--area', 'billing'), [E2E_CRITICAL, E2E_NESTED]);
  assert.deepEqual(list('--area', 'booking'), [E2E_TOP]);
  assert.deepEqual(list('--area', 'billing', '--tier', 'standard'), [E2E_NESTED]);
  assert.deepEqual(
    list('--tier', 'standard'),
    [BACKEND_SPEC, DISK_SPEC, DISK_SPEC_2, BFF_SPEC, E2E_NESTED, E2E_TOP].sort(),
  );
});

test('the command line rejects unknown arguments', () => {
  for (const args of [['list', '--area', 'nope'], ['list', '--tier'], ['select'], ['wat']]) {
    const result = spawnSync(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(result.status, 1, args.join(' '));
    assert.match(result.stderr, /test-select:/);
  }
});

test('real Jest finds related specs in both backend projects and only component specs in BFF', () => {
  const { backend, bff } = run(ROOT, [
    'apps/backend/src/shared/infrastructure/gcs/gcs-signed-url.adapter.ts',
    'apps/backend/src/contexts/loyalty/infrastructure/controllers/loyalty.controller.ts',
    'apps/bff/src/features/loyalty/loyalty.controller.ts',
  ]);
  assert.equal(backend.all, null);
  assert.ok(
    backend.specs.includes(
      'apps/backend/src/shared/infrastructure/gcs/gcs-signed-url.adapter.integration.spec.ts',
    ),
  );
  assert.ok(backend.specs.some((file) => file.includes('/contexts/loyalty/')));
  assert.equal(bff.all, null);
  assert.ok(
    bff.specs.includes('apps/bff/src/features/loyalty/loyalty.controller.component.spec.ts'),
  );
  assert.deepEqual(
    bff.specs.filter((file) => !file.endsWith('.component.spec.ts')),
    [],
  );
});

// Paths another area imports, pinned on the real map: a narrower mapping would skip these specs.
test('the real map names both disk-reading specs', () => {
  assert.deepEqual(readMap(ROOT).alwaysOnBackendChange, [
    'apps/backend/src/contexts/billing/application/use-cases/tenant-purge.end-to-end.integration.spec.ts',
    'apps/backend/src/test/entity-column-types.integration.spec.ts',
  ]);
});

test('the real map keeps cross-area changes covered', () => {
  const e2e = (file) => select(ROOT, [file], { includeCritical: true, findRelated: noRelated }).e2e;
  const covers = (file, ...names) => {
    const { specs } = e2e(file);
    for (const name of names) {
      assert.ok(specs.includes(`apps/web/e2e/${name}.spec.ts`), `${file} -> ${name}`);
    }
  };
  covers(
    'apps/backend/src/contexts/billing/application/use-cases/operator-delete-tenant.use-case.ts',
    'platform-owner',
    'tenant-purge-operator-delete',
  );
  covers(
    'apps/backend/src/contexts/booking/booking.module.ts',
    'billing-plan',
    'billing-suspended-experience',
  );
  covers(
    'apps/backend/src/contexts/loyalty/loyalty-purge.module.ts',
    'staff-booking-lifecycle',
    'my-account-detail-cancel',
  );
  covers('apps/web/features/platform/components/public/LeadFormWidget.tsx', 'guest-lead-form');
  covers(
    'apps/web/features/booking/components/dashboard/bookings/new-booking/NewBookingDurationStep.tsx',
    'booking-variable-duration',
  );
  for (const file of [
    'apps/web/app/[slug]/page.tsx',
    'apps/web/app/[slug]/booking/page.tsx',
    'apps/web/app/[slug]/my-account/page.tsx',
    'apps/web/app/[slug]/lead-form/page.tsx',
    'apps/web/playwright.config.ts',
    'apps/web/e2e/global-setup.cjs',
    'apps/web/e2e/helpers/auth/shared.ts',
    'apps/backend/src/shared/database/seed.ts',
    'docker/docker-compose.yml',
    '.github/workflows/app-tests.yml',
  ]) {
    assert.ok(e2e(file).all, file);
  }
  assert.equal(e2e('apps/web/app/dashboard/page.tsx').all, null);
});

test('the real map sends every test configuration change to every suite', () => {
  for (const file of [
    'apps/backend/jest.config.ts',
    'apps/backend/src/test/integration-gcs-setup.ts',
    'apps/bff/jest.config.ts',
    'apps/bff/src/test/component-lock-guard.ts',
    'apps/web/playwright.config.ts',
    'apps/web/vitest.config.ts',
    'apps/web/vitest.setup.ts',
    'apps/web/e2e/global-setup.cjs',
  ]) {
    const { backend, bff } = select(ROOT, [file], { findRelated: noRelated });
    assert.ok(backend.all, file);
    assert.ok(bff.all, file);
  }
});

const gitIn =
  (root) =>
  (...args) => {
    const identity = ['-c', 'user.email=t@example.com', '-c', 'user.name=t'];
    const result = spawnSync('git', [...identity, ...args], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };

// `main` moves after the branch starts; the PR renames one page and deletes a backend source.
function mergeFixture(t) {
  const root = fixture(t);
  const git = gitIn(root);
  write(root, '.gitignore', 'out/\njest-calls.jsonl\n');
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-qm', 'base');
  git('checkout', '-qb', 'feature');
  git('mv', 'apps/web/app/booking/page.tsx', 'apps/web/app/billing/moved.tsx');
  git('rm', '-q', 'apps/backend/src/contexts/a/a.ts');
  git('commit', '-qm', 'change');
  git('checkout', '-q', 'main');
  write(root, 'pnpm-lock.yaml', 'moved base');
  git('add', '-A');
  git('commit', '-qm', 'main moves');
  return { root, git };
}

const readOut = (root, suite) =>
  JSON.parse(fs.readFileSync(path.join(root, 'out', `${suite}.json`), 'utf8'));

test('plan reads renames and deletions of the PR alone from the merge commit', (t) => {
  const { root, git } = mergeFixture(t);
  git('merge', '-q', '--no-ff', 'feature', '-m', 'merge');
  const result = spawnCli(root, ['plan', '--out', 'out']);
  assert.equal(result.status, 0, result.stderr);
  // Both sides of the rename: booking and billing. The lockfile came from the base.
  assert.deepEqual(readOut(root, 'e2e').specs, ALL_E2E);
  assert.match(readOut(root, 'backend').all, /a\.ts cannot be traced/);
  assert.equal(readOut(root, 'bff').all, null);
  assert.deepEqual(readOut(root, 'bff').skipped, [BFF_SPEC]);
});

test('plan refuses a HEAD with one parent', (t) => {
  const { root } = mergeFixture(t);
  const result = spawnCli(root, ['plan', '--out', 'out']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /two parents/);
  assert.ok(!fs.existsSync(path.join(root, 'out')));
});

test('files prints a list and what it skips; an empty list must say so', (t) => {
  const root = fixture(t);
  const summary = path.join(root, 'summary.md');
  const files = (suite) =>
    spawnSync(process.execPath, [CLI, 'files', 'out', suite], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_STEP_SUMMARY: summary },
    });
  const list = { suite: 'bff', all: null, specs: [], skipped: [BFF_SPEC] };
  write(root, 'out/bff.json', JSON.stringify(list));
  assert.deepEqual([files('bff').status, files('bff').stdout], [0, '']);
  assert.match(fs.readFileSync(summary, 'utf8'), /0 of 1 spec files[\s\S]*a\.component\.spec\.ts/);
  for (const content of [undefined, '{', '{}', JSON.stringify({ ...list, suite: 'e2e' })]) {
    if (content !== undefined) write(root, 'out/backend.json', content);
    const result = files('backend');
    assert.equal(result.status, 1, content);
    assert.match(result.stderr, /test-select:/);
  }
});
