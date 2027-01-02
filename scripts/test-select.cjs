'use strict';

// The test catalog (TD84-S2): every integration, component and Playwright spec declares a tier, and
// every Playwright spec its areas, in header comments; `scripts/test-areas.json` maps source paths
// to areas. This file is the only reader of both: the `test-catalog` detector imports it, so the
// check and the selection cannot disagree. See docs/TEST_CATALOG.md.
//
//   node scripts/test-select.cjs list [--tier <tier>] [--area <area>]
//   node scripts/test-select.cjs select [--include-critical] [--] <changed path>...
//   node scripts/test-select.cjs plan --out <dir>
//   node scripts/test-select.cjs files <dir> <suite>
//
// `plan` is what a pull request runs (TD84-S4): from the merge commit CI checked out, it writes one
// list per suite (the critical specs and what `select` answers for the PR's own changes). `files`
// prints one list for a test job and writes what it skips to the job summary.
//
// `select` takes repository-relative paths; a path that no longer exists counts as deleted. It fails
// on an unreadable map, an invalid header or a Jest error, and never answers with an empty selection
// because of one.

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const ciPaths = require('./ci-changed-paths.cjs');

const MAP_FILE = 'scripts/test-areas.json';
const TIERS = ['critical', 'standard'];
const PATH_LISTS = [
  'noTestReads',
  'runEverything',
  'skip',
  'e2eRunEverything',
  'alwaysOnBackendChange',
];
// A suite is found by folder and suffix: a `**/` pattern would miss the top-level files.
const SUITES = {
  e2e: { root: 'apps/web/e2e/', suffix: '.spec.ts', areas: true },
  backend: { root: 'apps/backend/src/', suffix: '.integration.spec.ts', areas: false },
  bff: { root: 'apps/bff/src/', suffix: '.component.spec.ts', areas: false },
};
const HEADER_LINE = /^\/\/\s*@(\w+)\b(.*)$/;

// Next.js names folders `[slug]`; the matcher takes only `*` and `**`, so both sides drop brackets.
function matchesAny(files, patterns) {
  const plain = (value) => value.replace(/[[\]]/g, '_');
  return ciPaths.matchesAny(files.map(plain), patterns.map(plain));
}

function suiteOf(file) {
  return Object.keys(SUITES).find(
    (name) => file.startsWith(SUITES[name].root) && file.endsWith(SUITES[name].suffix),
  );
}

function isOtherSpec(file) {
  return file.startsWith('apps/') && /\.spec\.tsx?$/.test(file) && !suiteOf(file);
}

/** The header is the run of `// @name value` lines at the top of the file. */
function parseHeader(source, suite, knownAreas) {
  const tags = { tier: [], area: [] };
  const problems = [];
  for (const line of source.split('\n')) {
    const match = HEADER_LINE.exec(line.trimEnd());
    if (!match) break;
    if (tags[match[1]]) tags[match[1]].push(match[2].trim());
    else problems.push(`unknown header tag "@${match[1]}"`);
  }
  if (tags.tier.length !== 1) {
    problems.push(`needs exactly one "// @tier" line at the top, found ${tags.tier.length}`);
  } else if (!TIERS.includes(tags.tier[0])) {
    problems.push(`"@tier ${tags.tier[0]}" is not one of: ${TIERS.join(', ')}`);
  }
  const areas = tags.area
    .join(',')
    .split(',')
    .map((area) => area.trim())
    .filter(Boolean);
  if (!SUITES[suite].areas) {
    if (tags.area.length) problems.push('"@area" belongs only on a Playwright spec');
  } else if (tags.area.length !== 1 || !areas.length) {
    problems.push('needs exactly one non-empty "// @area <name>[, <name>]" line after "@tier"');
  } else {
    for (const area of areas) {
      if (!knownAreas.includes(area)) problems.push(`unknown area "${area}" (see ${MAP_FILE})`);
    }
    if (new Set(areas).size !== areas.length) problems.push('"@area" names an area twice');
  }
  return { tier: tags.tier[0], areas, problems };
}

function readMap(cwd) {
  let map;
  try {
    map = JSON.parse(fs.readFileSync(path.join(cwd, MAP_FILE), 'utf8'));
  } catch (error) {
    throw new Error(`${MAP_FILE} cannot be read: ${error.message}`);
  }
  const lists = [
    ...PATH_LISTS.map((key) => [key, map?.[key]]),
    ...Object.entries(map?.areas ?? {}),
  ];
  for (const [name, list] of lists) {
    if (!Array.isArray(list) || !list.length || list.some((item) => typeof item !== 'string')) {
      throw new Error(`${MAP_FILE}: "${name}" must be a non-empty list of paths`);
    }
  }
  if (!Object.keys(map.areas ?? {}).length) throw new Error(`${MAP_FILE}: no areas`);
  for (const suite of Object.keys(SUITES)) {
    const limit = map.criticalLimit?.[suite];
    if (!Number.isInteger(limit) || limit < 0) {
      throw new Error(`${MAP_FILE}: "criticalLimit.${suite}" must be a whole number`);
    }
  }
  return map;
}

function listSpecFiles(cwd) {
  return Object.values(SUITES).flatMap(({ root, suffix }) => {
    const folder = path.join(cwd, root);
    if (!fs.existsSync(folder)) return [];
    return fs
      .readdirSync(folder, { recursive: true })
      .map((entry) => root + entry.split(path.sep).join('/'))
      .filter((file) => file.endsWith(suffix) && !file.includes('/node_modules/'));
  });
}

function loadCatalog(cwd) {
  const map = readMap(cwd);
  const areaNames = Object.keys(map.areas);
  const problems = [];
  const specs = listSpecFiles(cwd)
    .sort()
    .map((file) => {
      const suite = suiteOf(file);
      const source = fs.readFileSync(path.join(cwd, file), 'utf8');
      const header = parseHeader(source, suite, areaNames);
      problems.push(...header.problems.map((problem) => `${file}: ${problem}`));
      return { file, suite, tier: header.tier, areas: header.areas };
    });
  if (problems.length) throw new Error(`invalid test headers:\n${problems.join('\n')}`);
  return { map, specs };
}

function list({ specs }, { tier, area }) {
  return specs
    .filter((spec) => (!tier || spec.tier === tier) && (!area || spec.areas.includes(area)))
    .map((spec) => spec.file);
}

// What one changed path asks of one suite. The first rule that matches wins.
function judge(file, suite, map, exists) {
  const own = suiteOf(file);
  if (own === suite) return exists ? { spec: file } : {};
  if (own || isOtherSpec(file)) return {};
  if (matchesAny([file], map.noTestReads)) return {};
  if (suite === 'e2e') return judgeE2e(file, map);
  if (matchesAny([file], map.runEverything)) return { all: `${file} is shared by every test` };
  if (matchesAny([file], map.skip)) return {};
  return judgeJest(file, suite, exists);
}

// A browser test imports nothing of what it exercises, so only the public pages and its own
// harness select everything; any other path selects its areas, and `main` runs the rest.
function judgeE2e(file, map) {
  if (matchesAny([file], map.e2eRunEverything)) {
    return { all: `${file} is a public page or part of the test harness` };
  }
  if (matchesAny([file], map.skip)) return {};
  return { areas: Object.keys(map.areas).filter((area) => matchesAny([file], map.areas[area])) };
}

// Import tracing walks only TypeScript files that still exist; the other apps never reach this one.
function judgeJest(file, suite, exists) {
  if (file.startsWith(`apps/${suite}/src/`)) {
    const traceable = exists && file.endsWith('.ts');
    return traceable ? { related: file } : { all: `${file} cannot be traced by imports` };
  }
  const app = /^apps\/([^/]+)\//.exec(file)?.[1];
  return app && app !== suite ? {} : { all: `${file} is not mapped` };
}

function runJest(cwd, suite, files) {
  const app = path.join(cwd, 'apps', suite);
  const projects =
    suite === 'backend' ? ['--selectProjects', 'integration', 'integration-gcs'] : [];
  const output = execFileSync(
    path.join(app, 'node_modules', '.bin', 'jest'),
    [...projects, '--listTests', '--json', '--findRelatedTests', ...files],
    { cwd: app, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 },
  );
  return JSON.parse(output.slice(output.indexOf('[')));
}

// Jest answers with absolute real paths; only this suite's specs are kept (BFF has unit specs too).
function relatedSpecs(cwd, suite, files, findRelated) {
  if (!files.length) return [];
  const root = fs.realpathSync(cwd);
  const relative = files.map((file) => file.slice(`apps/${suite}/`.length));
  return findRelated(cwd, suite, relative)
    .map((found) => path.relative(root, found).split(path.sep).join('/'))
    .filter((found) => suiteOf(found) === suite);
}

function selectSuite(cwd, suite, changed, catalog, { includeCritical, findRelated }) {
  const { map, specs } = catalog;
  const verdicts = changed.map((file) =>
    judge(file, suite, map, fs.existsSync(path.join(cwd, file))),
  );
  const mine = specs.filter((spec) => spec.suite === suite);
  const everything = verdicts.find((verdict) => verdict.all);
  if (everything) return { all: everything.all, specs: mine.map((spec) => spec.file) };

  const selected = new Set(verdicts.flatMap((verdict) => (verdict.spec ? [verdict.spec] : [])));
  const areas = new Set(verdicts.flatMap((verdict) => verdict.areas ?? []));
  for (const spec of mine) {
    if (spec.areas.some((area) => areas.has(area))) selected.add(spec.file);
    if (includeCritical && spec.tier === 'critical') selected.add(spec.file);
  }
  const related = verdicts.flatMap((verdict) => (verdict.related ? [verdict.related] : []));
  for (const file of relatedSpecs(cwd, suite, related, findRelated)) selected.add(file);
  const backendSource = changed.some(
    (file) => file.startsWith('apps/backend/src/') && !/\.spec\.ts$/.test(file),
  );
  if (suite === 'backend' && backendSource) {
    for (const file of map.alwaysOnBackendChange) selected.add(file);
  }
  return { all: null, specs: [...selected].sort() };
}

function select(cwd, changed, { includeCritical = false, findRelated = runJest } = {}) {
  const catalog = loadCatalog(cwd);
  const options = { includeCritical, findRelated };
  return Object.fromEntries(
    Object.keys(SUITES).map((suite) => [suite, selectSuite(cwd, suite, changed, catalog, options)]),
  );
}

function git(cwd, args) {
  const options = { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };
  return execFileSync('git', args, { ...options, maxBuffer: 64 * 1024 * 1024 });
}

// On `pull_request` CI checks out the merge commit, so its first parent is the base as tested.
function mergeChanges(cwd) {
  const commits = git(cwd, ['rev-list', '--parents', '-n', '1', 'HEAD']).trim().split(' ');
  if (commits.length !== 3) {
    throw new Error('HEAD is not a merge commit with two parents: cannot tell what the PR changed');
  }
  const output = git(cwd, ['diff', '--no-renames', '--name-only', '-z', 'HEAD^1', 'HEAD']);
  return output.split('\0').filter(Boolean);
}

const listFile = (dir, suite) => path.join(dir, `${suite}.json`);

function plan(cwd, out, { findRelated = runJest } = {}) {
  const changed = mergeChanges(cwd);
  const selection = select(cwd, changed, { includeCritical: true, findRelated });
  const every = loadCatalog(cwd).specs;
  fs.mkdirSync(path.resolve(cwd, out), { recursive: true });
  return Object.entries(selection).map(([suite, { all, specs }]) => {
    const skipped = every
      .filter((spec) => spec.suite === suite && !specs.includes(spec.file))
      .map((spec) => spec.file);
    const list = { suite, all, specs, skipped };
    fs.writeFileSync(listFile(path.resolve(cwd, out), suite), JSON.stringify(list, null, 2));
    return `${suite}: ${specs.length} selected, ${skipped.length} skipped${all ? ` (${all})` : ''}`;
  });
}

/** A list a test job can trust: anything else is an error, never "nothing to run". */
function readList(dir, suite) {
  const file = listFile(dir, suite);
  let list;
  try {
    list = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${file} cannot be read: ${error.message}`);
  }
  const paths = [list?.specs, list?.skipped];
  const valid = paths.every((p) => Array.isArray(p) && p.every((item) => typeof item === 'string'));
  if (list?.suite !== suite || !valid) throw new Error(`${file} is not a ${suite} selection list`);
  return list;
}

function summarize({ suite, all, specs, skipped }) {
  const total = specs.length + skipped.length;
  const why = all ? `Everything runs: ${all}.` : 'Critical, changed and related specs run.';
  const lines = [`### ${suite}: ${specs.length} of ${total} spec files selected`, '', why];
  if (skipped.length) {
    lines.push(
      '',
      `<details><summary>Skipped ${skipped.length}: not critical, not related to the change</summary>`,
      '',
      ...skipped.map((file) => `- ${file}`),
      '',
      '</details>',
    );
  }
  return `${lines.join('\n')}\n`;
}

function parseListArgs(args, map) {
  const options = {};
  for (let index = 0; index < args.length; index += 2) {
    const name = /^--(tier|area)$/.exec(args[index])?.[1];
    const value = args[index + 1];
    if (!name || !value) throw new Error(`unknown or incomplete argument: ${args[index]}`);
    const known = name === 'tier' ? TIERS : Object.keys(map.areas);
    if (!known.includes(value)) throw new Error(`unknown ${name} "${value}": ${known.join(', ')}`);
    options[name] = value;
  }
  return options;
}

function parseSelectArgs(args) {
  const includeCritical = args.includes('--include-critical');
  const paths = args.filter((arg) => arg !== '--include-critical' && arg !== '--');
  const unknown = paths.find((arg) => arg.startsWith('--'));
  if (unknown) throw new Error(`unknown argument: ${unknown}`);
  if (!paths.length && !includeCritical) throw new Error('select needs at least one changed path');
  return { includeCritical, paths };
}

function main(argv, cwd) {
  const [command, ...rest] = argv;
  if (command === 'list') {
    const catalog = loadCatalog(cwd);
    return list(catalog, parseListArgs(rest, catalog.map)).join('\n');
  }
  if (command === 'select') {
    const { includeCritical, paths } = parseSelectArgs(rest);
    return JSON.stringify(select(cwd, paths, { includeCritical }), null, 2);
  }
  if (command === 'plan') {
    if (rest.length !== 2 || rest[0] !== '--out') throw new Error('usage: plan --out <dir>');
    return plan(cwd, rest[1]).join('\n');
  }
  if (command === 'files') {
    const [dir, suite] = rest;
    if (rest.length !== 2 || !SUITES[suite]) throw new Error('usage: files <dir> <suite>');
    const list = readList(path.resolve(cwd, dir), suite);
    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (summary) fs.appendFileSync(summary, summarize(list));
    return list.specs.join('\n');
  }
  throw new Error('usage: test-select.cjs list|select|plan|files ...');
}

if (require.main === module) {
  try {
    const output = main(process.argv.slice(2), process.cwd());
    if (output) process.stdout.write(`${output}\n`);
  } catch (error) {
    process.stderr.write(`test-select: ${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = {
  MAP_FILE,
  SUITES,
  loadCatalog,
  matchesAny,
  parseHeader,
  readList,
  readMap,
  select,
  suiteOf,
};
