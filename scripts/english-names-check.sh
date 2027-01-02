#!/usr/bin/env bash
# scripts/english-names-check.sh
# Runs the `english-names` architecture-check detector on its own (the same rule, word list and
# exceptions that `pnpm architecture-check` enforces on every push and in CI): every path, i18n key
# name, test id and declared or exported name in apps/ and packages/, and every path under journeys/
# and prototypes/, is English. In code, Portuguese lives only in the values of packages/i18n/locales/**.
#
# Prints one `file:line [english-names] ...` line per finding and exits non-zero on any finding, or when
# the detector cannot run, so scripts/pre-pr.sh never reads a failed run as a clean one.

set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
exec pnpm --silent --filter @ikaro/architecture-check run english-names
