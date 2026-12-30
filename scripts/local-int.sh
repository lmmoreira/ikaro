#!/usr/bin/env bash
# scripts/local-int.sh — the local entry point for integration and component specs (TD82). It takes the
# shared lock (scripts/heavy-lock.sh); CI runs the suites directly.
#
#   pnpm local:int backend <jest args>   integration specs, both Jest projects
#   pnpm local:int bff <jest args>       component specs
#   pnpm local:int <backend|bff> --all   the whole suite
set -u

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

usage() {
  echo "usage: pnpm local:int <backend|bff> <jest args...> | --all" >&2
  echo "  e.g. pnpm local:int backend src/contexts/booking/x.integration.spec.ts" >&2
  echo "       pnpm local:int backend --findRelatedTests src/contexts/booking/x.ts" >&2
  exit 2
}

# Runs each backend project that has a matching spec. Both runs write to the same places, so a report file
# asked for with --outputFile is refused when both would run. The specs are listed first, so a Jest failure is
# never read as "no match". Returns the first non-zero status.
run_backend() {
  local entry script project listed status=0 code report=false
  local -a matched=()
  cd "$root/apps/backend" || return 1
  # Jest's listing obeys --json and --outputFile, so the listing runs without them.
  local arg skip=false
  local -a select=()
  for arg in "$@"; do
    if [ "$skip" = true ]; then
      skip=false
      continue
    fi
    case "$arg" in
      --outputFile | --output-file)
        skip=true
        report=true
        ;;
      --outputFile=* | --output-file=*) report=true ;;
      --json | --json=*) ;;
      *) select+=("$arg") ;;
    esac
  done
  for entry in main:integration gcs:integration-gcs; do
    project=${entry#*:}
    if ! listed=$(pnpm exec jest --selectProjects "$project" --listTests "${select[@]}"); then
      echo "local:int: jest could not list the specs of $project" >&2
      [ "$status" -ne 0 ] || status=1
      continue
    fi
    grep -q '\.spec\.ts$' <<<"$listed" || continue
    matched+=("test:integration:${entry%%:*}")
  done
  if [ "$report" = true ] && [ "${#matched[@]}" -gt 1 ]; then
    echo "local:int: both backend projects match, so the second would overwrite the --outputFile report of the first; nothing was run" >&2
    echo "  run the specs of one project at a time (the gcs ones have 'gcs' in their file name), or drop --outputFile" >&2
    return 2
  fi
  for script in "${matched[@]}"; do
    pnpm run "$script" "$@"
    code=$?
    [ "$status" -ne 0 ] || status=$code
  done
  if [ "${#matched[@]}" -eq 0 ] && [ "$status" -eq 0 ]; then
    echo "local:int: no integration spec matches: $*" >&2
    return 1
  fi
  return "$status"
}

# `test:component` selects by a path pattern, which Jest would add to (not intersect with) a path given
# here. With arguments, unit specs are ignored instead.
run_bff() {
  cd "$root/apps/bff" || return 1
  if [ "$#" -eq 0 ]; then
    pnpm run test:component
    return
  fi
  # The flag takes several values, so it goes after the arguments: before them it would swallow their paths.
  pnpm exec jest "$@" '--testPathIgnorePatterns=^(?!.*component\.spec\.ts$)'
}

locked=false
if [ "${1:-}" = "--locked" ]; then
  locked=true
  shift
fi

target=${1:-}
case "$target" in
  backend | bff) shift ;;
  *) usage ;;
esac
[ "${1:-}" != "--" ] || shift
[ "$#" -gt 0 ] || usage

if [ "$locked" = false ]; then
  exec bash "$root/scripts/heavy-lock.sh" "local:int $target" bash "$root/scripts/local-int.sh" --locked "$target" "$@"
fi

[ "$*" != "--all" ] || set --
"run_$target" "$@"
