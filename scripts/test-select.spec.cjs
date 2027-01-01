'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { select, loadCatalog } = require('./test-select.cjs');

const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(__dirname, 'test-select.cjs');

const E2E_TOP = 'apps/web/e2e/top.spec.ts';
const E2E_NESTED = 'apps/web/e2e/helpers/billing/nested.spec.ts';
const E2E_CRITICAL = 'apps/web/e2e/critical.spec.ts';
const BACKEND_SPEC = 'apps/backend/src/contexts/a/a.integration.spec.ts';
const DISK_SPEC = 'apps/backend/src/test/disk.integration.spec.ts';
const BFF_SPEC = 'apps/bff/src/features/a/a.component.spec.ts';
const ALL_E2E = [E2E_CRITICAL, E2E_NESTED, E2E_TOP];

const MAP = {
  runEverything: [
    'packages/**',
    'apps/**/migrations/**',
    'apps/backend/src/shared/database/seed*',
    'pnpm-lock.yaml',
    '.github/**',
    'apps/*/jest.config.ts',
    'docs/run-everything.md',
  ],
  skip: ['docs/**'],
  e2eShared: ['apps/web/shared/**'],
  alwaysOnBackendChange: [DISK_SPEC],
  areas: {
    booking: ['apps/web/app/booking/**', 'apps/web/shared/overlap.ts'],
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
  for (const file of [BACKEND_SPEC, DISK_SPEC, BFF_SPEC]) write(root, file, '// @tier standard\n');
  for (const file of [
    'apps/web/app/booking/page.tsx',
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

const noRelated = () => [];

function run(root, changed, options) {
  return select(root, changed, { findRelated: noRelated, ...options });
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

test('an unknown path and shared code select every E2E spec, even inside an area', (t) => {
  const root = fixture(t);
  for (const file of ['apps/web/other/thing.ts', 'apps/web/shared/overlap.ts']) {
    const { e2e } = run(root, [file]);
    assert.ok(e2e.all, file);
    assert.deepEqual(e2e.specs, ALL_E2E);
  }
});

test('a skipped path selects nothing and does not hide a run-everything path', (t) => {
  const root = fixture(t);
  for (const suite of Object.values(run(root, ['docs/a.md']))) {
    assert.deepEqual(suite, { all: null, specs: [] });
  }
  for (const suite of Object.values(run(root, ['docs/run-everything.md']))) assert.ok(suite.all);
  for (const suite of Object.values(run(root, ['docs/a.md', 'pnpm-lock.yaml'])))
    assert.ok(suite.all);
});

test('each run-everything trigger selects every spec of every suite', (t) => {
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
    for (const [name, suite] of Object.entries(run(root, [file]))) {
      assert.ok(suite.all, `${file} -> ${name}`);
      assert.ok(suite.specs.length, `${file} -> ${name}`);
    }
  }
});

test('a deleted or renamed source and a non-TypeScript file cannot be traced', (t) => {
  const root = fixture(t);
  assert.ok(run(root, ['apps/backend/src/contexts/a/gone.ts']).backend.all);
  assert.ok(run(root, ['apps/bff/src/features/a/gone.ts']).bff.all);
  assert.ok(run(root, ['apps/web/app/booking/gone.tsx']).e2e.all);
  assert.ok(run(root, ['apps/backend/src/contexts/a/template.json']).backend.all);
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
  const { e2e } = run(root, ['docs/a.md'], { includeCritical: true });
  assert.deepEqual(e2e.specs, [E2E_CRITICAL]);
});

test('backend source changes trace imports and add the specs that read files', (t) => {
  const root = fixture(t);
  const calls = [];
  const findRelated = (cwd, suite, files) => {
    calls.push([suite, files]);
    return [
      path.join(root, BACKEND_SPEC),
      path.join(root, 'apps/backend/src/contexts/a/a.spec.ts'),
    ];
  };
  const { backend } = select(root, ['apps/backend/src/contexts/a/a.ts'], { findRelated });
  assert.deepEqual(calls, [['backend', ['src/contexts/a/a.ts']]]);
  assert.deepEqual(backend.specs, [BACKEND_SPEC, DISK_SPEC]);
  assert.deepEqual(run(root, ['apps/backend/src/contexts/a/a.spec.ts']).backend.specs, []);
  assert.deepEqual(run(root, ['apps/backend/src/contexts/a/a.spec.ts']).e2e, {
    all: null,
    specs: [],
  });
});

test('zero related specs is a result; a failing Jest run is an error', (t) => {
  const root = fixture(t);
  assert.deepEqual(run(root, ['apps/bff/src/features/a/a.ts']).bff, { all: null, specs: [] });
  const findRelated = () => {
    throw new Error('jest failed');
  };
  assert.throws(
    () => select(root, ['apps/bff/src/features/a/a.ts'], { findRelated }),
    /jest failed/,
  );
});

test('an unreadable or malformed map and an invalid header are errors', (t) => {
  assert.throws(() => run(fixture(t, { map: '{' }), ['docs/a.md']), /cannot be read/);
  assert.throws(() => run(fixture(t, { map: { ...MAP, skip: [] } }), ['docs/a.md']), /"skip"/);
  assert.throws(() => run(fixture(t, { map: { ...MAP, areas: {} } }), ['docs/a.md']), /no areas/);
  const root = fixture(t);
  write(root, E2E_NESTED, 'import x from "y";\n');
  assert.throws(() => run(root, ['docs/a.md']), /nested\.spec\.ts: needs exactly one/);
});

test('specs are found at the top level and in subfolders', (t) => {
  const files = loadCatalog(fixture(t)).specs.map((spec) => spec.file);
  assert.deepEqual(files, [BACKEND_SPEC, DISK_SPEC, BFF_SPEC, ...ALL_E2E].sort());
});

function cli(...args) {
  return execFileSync(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: 'utf8' })
    .trim()
    .split('\n')
    .filter(Boolean);
}

test('the command line lists the real catalog by tier and by area', () => {
  const { specs } = loadCatalog(ROOT);
  const expected = (wanted) => specs.filter(wanted).map((spec) => spec.file);
  assert.deepEqual(
    cli('list'),
    expected(() => true),
  );
  assert.deepEqual(
    cli('list', '--tier', 'critical'),
    expected((s) => s.tier === 'critical'),
  );
  assert.deepEqual(
    cli('list', '--area', 'loyalty'),
    expected((s) => s.areas.includes('loyalty')),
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
  const { backend, bff } = select(ROOT, [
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
test('the real map keeps cross-area changes covered', () => {
  const e2e = (file) => select(ROOT, [file], { findRelated: noRelated }).e2e;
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
  for (const file of [
    'apps/web/features/customer/components/SwitchTenantClient.tsx',
    'apps/web/app/dashboard/page.tsx',
  ]) {
    assert.ok(e2e(file).all, file);
  }
});
