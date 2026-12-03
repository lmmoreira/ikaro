'use strict';

// Where every Jest config keeps its cache (TD70). Jest's own default is `<os.tmpdir()>/jest_<uid>`,
// and on the development host `/tmp` is a RAM-backed tmpfs, so the cache (about 1.9 GB) counts
// against RAM and swap even when nothing runs and earlyoom ends up killing Jest workers. A cache
// belongs on disk, under the per-user cache directory.
//
//   const { jestCacheDirectory } = require('../../scripts/jest-cache-directory.cjs');
//   cacheDirectory: jestCacheDirectory('backend')
//
// The base is `XDG_CACHE_HOME` when it is an absolute path, otherwise `~/.cache`. It never reads
// `os.tmpdir()` or `TMPDIR`, so exporting `TMPDIR` cannot send a cache back to tmpfs. (A contributor
// who points an absolute `XDG_CACHE_HOME` at tmpfs chose that; the helper cannot tell what backs a
// path.) The `jest-cache-directory` detector in `packages/architecture-check` fails CI when any
// project of a Jest config resolves a `cacheDirectory` outside this base, and `docs/ENGINEERING_RULES_TESTING.md` § Where the Jest
// cache lives says how to clear it.

const os = require('node:os');
const path = require('node:path');

const CACHE_FOLDER = 'ikaro';
const JEST_FOLDER = 'jest';

// `<base>/ikaro`: the folder every cache of this repository lives in.
function jestCacheRoot() {
  const xdg = process.env.XDG_CACHE_HOME;
  const base = xdg && path.isAbsolute(xdg) ? xdg : path.join(os.homedir(), '.cache');
  return path.join(base, CACHE_FOLDER);
}

// `<base>/ikaro/jest/<name>`: one folder per Jest config, so two configs never share a haste map.
function jestCacheDirectory(name) {
  if (typeof name !== 'string' || name.length === 0 || /[\\/]/.test(name) || name === '..') {
    throw new Error(`jestCacheDirectory needs a plain folder name, got ${JSON.stringify(name)}`);
  }
  return path.join(jestCacheRoot(), JEST_FOLDER, name);
}

module.exports = { jestCacheDirectory, jestCacheRoot };
