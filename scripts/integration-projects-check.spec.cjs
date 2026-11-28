const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  PROJECTS,
  checkProjects,
  compareProjects,
  describeProblems,
  listOnDisk,
} = require('./integration-projects-check.cjs');

const onDisk = [
  'src/a.integration.spec.ts',
  'src/b.integration.spec.ts',
  'src/c-gcs.integration.spec.ts',
];

test('passes when the projects together list exactly the files on disk, each once', () => {
  const result = compareProjects({
    onDisk,
    byProject: {
      integration: ['src/a.integration.spec.ts', 'src/b.integration.spec.ts'],
      'integration-gcs': ['src/c-gcs.integration.spec.ts'],
    },
  });
  assert.equal(result.ok, true);
});

test('fails for a spec that no project matches, because it would never run', () => {
  const result = compareProjects({
    onDisk,
    byProject: {
      integration: ['src/a.integration.spec.ts'],
      'integration-gcs': ['src/c-gcs.integration.spec.ts'],
    },
  });
  assert.equal(result.ok, false);
  assert.deepEqual(result.missing, ['src/b.integration.spec.ts']);
  assert.match(describeProblems(result), /no integration project/);
});

test('fails for a spec that two projects match, because it would run twice', () => {
  const result = compareProjects({
    onDisk,
    byProject: {
      integration: onDisk,
      'integration-gcs': ['src/c-gcs.integration.spec.ts'],
    },
  });
  assert.equal(result.ok, false);
  assert.deepEqual(result.duplicated, [
    'src/c-gcs.integration.spec.ts (integration, integration-gcs)',
  ]);
});

test('fails for a file a project lists that is not on disk', () => {
  const result = compareProjects({
    onDisk: ['src/a.integration.spec.ts'],
    byProject: { integration: ['src/a.integration.spec.ts', 'src/gone.integration.spec.ts'] },
  });
  assert.deepEqual(result.unknown, ['src/gone.integration.spec.ts']);
});

test('checkProjects lists each project and compares the union with the disk', () => {
  const lists = {
    integration: ['src/a.integration.spec.ts', 'src/b.integration.spec.ts'],
    'integration-gcs': ['src/c-gcs.integration.spec.ts'],
  };
  const asked = [];
  const result = checkProjects({
    projects: PROJECTS,
    list: (project) => {
      asked.push(project);
      return lists[project];
    },
    onDisk,
  });
  assert.deepEqual(asked, ['integration', 'integration-gcs']);
  assert.equal(result.ok, true);
});

test('listOnDisk finds the integration specs and skips other files and the migrations folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-projects-'));
  const src = path.join(dir, 'src');
  fs.mkdirSync(path.join(src, 'ctx', 'migrations'), { recursive: true });
  fs.writeFileSync(path.join(src, 'ctx', 'x.integration.spec.ts'), '');
  fs.writeFileSync(path.join(src, 'ctx', 'x.spec.ts'), '');
  fs.writeFileSync(path.join(src, 'ctx', 'migrations', 'm.integration.spec.ts'), '');
  assert.deepEqual(listOnDisk(src, dir), [path.join('src', 'ctx', 'x.integration.spec.ts')]);
});
