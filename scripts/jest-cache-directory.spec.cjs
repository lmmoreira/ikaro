const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { jestCacheDirectory, jestCacheRoot } = require('./jest-cache-directory.cjs');

// Runs `body` with the given environment variables set (undefined deletes one), then restores them.
function withEnv(env, body) {
  const saved = {};
  for (const key of Object.keys(env)) saved[key] = process.env[key];
  try {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    body();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('defaults to <homedir>/.cache/ikaro/jest/<name>', () => {
  withEnv({ XDG_CACHE_HOME: undefined }, () => {
    assert.equal(
      jestCacheDirectory('types'),
      path.join(os.homedir(), '.cache', 'ikaro', 'jest', 'types'),
    );
  });
});

test('an absolute XDG_CACHE_HOME replaces the base', () => {
  withEnv({ XDG_CACHE_HOME: '/data/cache' }, () => {
    assert.equal(jestCacheDirectory('types'), path.join('/data/cache', 'ikaro', 'jest', 'types'));
  });
});

test('a relative or empty XDG_CACHE_HOME is ignored', () => {
  const fallback = path.join(os.homedir(), '.cache', 'ikaro', 'jest', 'types');
  for (const value of ['cache', './cache', '../cache', '']) {
    withEnv({ XDG_CACHE_HOME: value }, () => {
      assert.equal(
        jestCacheDirectory('types'),
        fallback,
        `XDG_CACHE_HOME=${JSON.stringify(value)}`,
      );
    });
  }
});

test('never reads TMPDIR: exporting it leaves the result unchanged', () => {
  let withoutTmpdir;
  withEnv({ XDG_CACHE_HOME: undefined, TMPDIR: undefined }, () => {
    withoutTmpdir = jestCacheDirectory('backend');
  });
  withEnv({ XDG_CACHE_HOME: undefined, TMPDIR: '/tmp/somewhere-else' }, () => {
    assert.equal(jestCacheDirectory('backend'), withoutTmpdir);
    assert.ok(!jestCacheDirectory('backend').startsWith('/tmp/somewhere-else'));
  });
});

test('two names give two directories', () => {
  assert.notEqual(jestCacheDirectory('backend'), jestCacheDirectory('bff'));
});

test('jestCacheRoot is the parent of the jest folder, for the default and a relative XDG_CACHE_HOME', () => {
  for (const value of [undefined, 'relative/path', '/data/cache']) {
    withEnv({ XDG_CACHE_HOME: value }, () => {
      assert.equal(path.dirname(path.dirname(jestCacheDirectory('types'))), jestCacheRoot());
    });
  }
});

test('rejects a name that is not a plain folder name', () => {
  for (const name of ['', '..', 'a/b', 'a\\b', undefined, 42]) {
    assert.throws(() => jestCacheDirectory(name), /plain folder name/, String(name));
  }
});
