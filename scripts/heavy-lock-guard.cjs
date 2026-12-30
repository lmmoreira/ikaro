'use strict';

// Refuses a heavy test run that was started directly, outside the lock (TD82). The integration and
// component Jest setups call it, so a local run goes through `pnpm local:int`; the Playwright global
// setup calls it, so one goes through `pnpm local:e2e`.
//
// It protects against accidents, not against intent: GitHub Actions is recognised by a variable anyone
// can set, and a different IKARO_LOCK_DIR or slot count weakens the coordination.

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const LOCK_SCRIPT = path.join(__dirname, 'heavy-lock.sh');

const INTEGRATION_REFUSAL =
  'Integration and component specs do not run directly on a developer machine. Use ' +
  '`pnpm local:int backend <path>` or `pnpm local:int bff <path>` (`--all` for a whole suite). ' +
  'It takes the shared lock, so parallel sessions do not exhaust the memory of the host.';

function assertHeavyLockOwned(env = process.env, refusal = INTEGRATION_REFUSAL) {
  if (env.GITHUB_ACTIONS === 'true') return;
  const result = spawnSync('bash', [LOCK_SCRIPT, '--owns'], { env, stdio: 'ignore' });
  if (result.status === 0) return;
  throw new Error(refusal);
}

module.exports = { assertHeavyLockOwned };
