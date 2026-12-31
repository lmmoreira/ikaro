'use strict';

// What a range of commits means for CI (TD84-S0), from the lists in `.github/app-paths.yml`.
//
//   node scripts/ci-changed-paths.cjs detect --base <sha> --head <sha>   -> test=, deploy=
//   node scripts/ci-changed-paths.cjs detect --force                    -> both true
//   node scripts/ci-changed-paths.cjs stale --head <sha> --tip <ref>    -> stale=
//
// Every commit of the range is read, not the difference between its two ends: a change and its
// revert still count. History that cannot be read fails `detect` and makes `stale` say true.
// The results are printed and appended to $GITHUB_OUTPUT. No dependency: it runs before install.

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PATHS_FILE = path.join('.github', 'app-paths.yml');

function parsePathLists(text) {
  const lists = {};
  let current;
  for (const line of text.split('\n')) {
    if (/^\s*(#.*)?$/.test(line)) continue;
    const key = /^([a-z]+):\s*$/.exec(line);
    const item = /^\s+-\s+'([^']+)'\s*$/.exec(line);
    if (key) {
      current = [];
      lists[key[1]] = current;
    } else if (item && current) {
      current.push(item[1]);
    } else {
      throw new Error(`${PATHS_FILE}: unreadable line: ${line}`);
    }
  }
  for (const name of ['app', 'deploy']) {
    if (!lists[name]?.length) throw new Error(`${PATHS_FILE}: the "${name}" list is missing`);
  }
  return lists;
}

function toRegExp(pattern) {
  if (/[?[\]{}()!+@|]/.test(pattern.replace(/^\./, ''))) {
    throw new Error(`${PATHS_FILE}: only "*" and "**" are supported: ${pattern}`);
  }
  const source = pattern
    .split('**')
    .map((part) =>
      part
        .split('*')
        .map((literal) => literal.replaceAll('.', String.raw`\.`))
        .join('[^/]*'),
    )
    .join('.*');
  return new RegExp(`^${source}$`);
}

function matchesAny(files, patterns) {
  const expressions = patterns.map(toRegExp);
  return files.some((file) => expressions.some((expression) => expression.test(file)));
}

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** Every path any commit in `base..head` touched, both sides of a rename included. */
function changedFiles(cwd, base, head) {
  if (git(cwd, ['rev-parse', '--is-shallow-repository']).trim() !== 'false') {
    throw new Error('the checkout is shallow, so the history is incomplete');
  }
  // Throws when `base` is unknown or not an ancestor of `head`.
  git(cwd, ['merge-base', '--is-ancestor', base, head]);
  const names = ['--no-renames', '--name-only', '-z'];
  // Commit by commit, so a change and its revert both count. A merge lists only what differs from
  // every parent (a conflict resolution); what it took whole from one side is that side's commit,
  // or history `base` already has.
  const perCommit = git(cwd, [
    'log',
    '--diff-merges=combined',
    '--format=',
    ...names,
    `${base}..${head}`,
  ]);
  // The net difference also catches a merge that dropped a change `base` already had.
  const net = git(cwd, ['diff', ...names, base, head]);
  const paths = `${perCommit}\0${net}`.split('\0').map((entry) => entry.replace(/^\n+/, ''));
  return [...new Set(paths)].filter(Boolean);
}

function detect({ cwd, lists, base, head, force }) {
  if (force) return { test: true, deploy: true };
  const files = changedFiles(cwd, base, head);
  const deploy = matchesAny(files, lists.deploy);
  return { test: deploy || matchesAny(files, lists.app), deploy };
}

function isStale({ cwd, lists, head, tip }) {
  try {
    return { stale: matchesAny(changedFiles(cwd, head, tip), lists.deploy) };
  } catch (error) {
    return { stale: true, reason: error.message };
  }
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = { command };
  for (let index = 0; index < rest.length; index += 1) {
    const name = /^--(base|head|tip|force)$/.exec(rest[index])?.[1];
    if (!name) throw new Error(`unknown argument: ${rest[index]}`);
    if (name === 'force') {
      options.force = true;
    } else {
      index += 1;
      if (!rest[index]) throw new Error(`--${name} needs a value`);
      options[name] = rest[index];
    }
  }
  const required = { detect: options.force ? [] : ['base', 'head'], stale: ['head', 'tip'] };
  if (!Object.hasOwn(required, command)) throw new Error('expected "detect" or "stale"');
  const missing = required[command].filter((name) => !options[name]);
  if (missing.length) throw new Error(`${command} needs --${missing.join(' and --')}`);
  return options;
}

function main(argv, cwd = process.cwd(), outputFile = process.env.GITHUB_OUTPUT) {
  const options = parseArgs(argv);
  const lists = parsePathLists(fs.readFileSync(path.join(cwd, PATHS_FILE), 'utf8'));
  const run = options.command === 'detect' ? detect : isStale;
  const { reason, ...result } = run({ ...options, cwd, lists });
  if (reason) console.log(`::warning::Treating this run as stale, history unreadable: ${reason}`);
  const lines = Object.entries(result).map(([name, value]) => `${name}=${value}`);
  console.log(lines.join('\n'));
  if (outputFile) fs.appendFileSync(outputFile, `${lines.join('\n')}\n`);
  return result;
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { changedFiles, detect, isStale, main, matchesAny, parseArgs, parsePathLists };
