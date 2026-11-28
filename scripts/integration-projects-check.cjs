'use strict';

// Every backend `*.integration.spec.ts` file must belong to exactly one Jest integration project
// (TD62): `integration` runs everything without `--experimental-vm-modules`, `integration-gcs`
// runs the real-storage specs with it. A spec that matches neither would silently never run, and
// one that matches both would run twice, so the projects together must list exactly the files on
// disk (the folders Jest ignores, `/migrations/`, excepted, as in jest.config.ts).
//
//   node scripts/integration-projects-check.cjs     (from the repository root)
//
// It only lists tests (no containers start), so it takes a few seconds.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PROJECTS = ['integration', 'integration-gcs'];
const SPEC_SUFFIX = '.integration.spec.ts';
const IGNORED_FOLDER = `${path.sep}migrations${path.sep}`;

function compareProjects({ onDisk, byProject }) {
  const owners = new Map();
  for (const [project, files] of Object.entries(byProject)) {
    for (const file of files) {
      owners.set(file, [...(owners.get(file) ?? []), project]);
    }
  }
  const diskSet = new Set(onDisk);
  const problems = {
    missing: onDisk.filter((file) => !owners.has(file)).sort(),
    duplicated: [...owners]
      .filter(([, projects]) => projects.length > 1)
      .map(([file, projects]) => `${file} (${projects.join(', ')})`)
      .sort(),
    unknown: [...owners.keys()].filter((file) => !diskSet.has(file)).sort(),
  };
  return { ...problems, ok: Object.values(problems).every((list) => list.length === 0) };
}

function listOnDisk(srcDir, base) {
  const found = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (fs.statSync(full).isDirectory()) walk(full);
      else if (full.endsWith(SPEC_SUFFIX) && !full.includes(IGNORED_FOLDER)) {
        found.push(path.relative(base, full));
      }
    }
  };
  walk(srcDir);
  return found.sort();
}

function listProject(project, backendDir) {
  // `jest/bin/jest.js` is not an exported subpath, so find the package and walk to its binary.
  const jest = path.join(
    path.dirname(require.resolve('jest/package.json', { paths: [backendDir] })),
    'bin',
    'jest.js',
  );
  const result = spawnSync(process.execPath, [jest, '--listTests', '--selectProjects', project], {
    cwd: backendDir,
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '' },
  });
  if (result.status !== 0) {
    throw new Error(`jest --listTests for project ${project} failed:\n${result.stderr}`);
  }
  return result.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.endsWith(SPEC_SUFFIX))
    .map((line) => path.relative(backendDir, line))
    .sort();
}

function checkProjects({ projects, list, onDisk }) {
  const byProject = {};
  for (const project of projects) byProject[project] = list(project);
  return compareProjects({ onDisk, byProject });
}

function describeProblems(result) {
  const lines = [];
  if (result.missing.length) {
    lines.push(
      'Matched by no integration project (it would never run):',
      ...result.missing.map((f) => `  ${f}`),
    );
  }
  if (result.duplicated.length) {
    lines.push(
      'Matched by more than one project (it would run twice):',
      ...result.duplicated.map((f) => `  ${f}`),
    );
  }
  if (result.unknown.length) {
    lines.push('Listed by a project but not on disk:', ...result.unknown.map((f) => `  ${f}`));
  }
  return lines.join('\n');
}

module.exports = { PROJECTS, checkProjects, compareProjects, describeProblems, listOnDisk };

if (require.main === module) {
  const backendDir = path.resolve(process.cwd(), 'apps', 'backend');
  const result = checkProjects({
    projects: PROJECTS,
    list: (project) => listProject(project, backendDir),
    onDisk: listOnDisk(path.join(backendDir, 'src'), backendDir),
  });
  if (result.ok) {
    console.log(
      `integration-projects: every integration spec belongs to exactly one project (${PROJECTS.join(', ')}).`,
    );
  } else {
    console.error(describeProblems(result));
    process.exitCode = 1;
  }
}
