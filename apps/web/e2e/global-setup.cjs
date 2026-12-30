'use strict';

// Playwright global setup: a direct run on a developer machine is refused (TD82). CommonJS on purpose:
// the web image does not copy `scripts/`, and `next build` type-checks every `.ts` file of the app.

const { assertHeavyLockOwned } = require('../../../scripts/heavy-lock-guard.cjs');

module.exports = () =>
  assertHeavyLockOwned(
    process.env,
    'Playwright does not run directly on a developer machine. Use `pnpm local:e2e <spec or args>` ' +
      '(`--all` for the whole suite): it starts the stack, runs the tests and removes everything, ' +
      'under the shared lock.',
  );
