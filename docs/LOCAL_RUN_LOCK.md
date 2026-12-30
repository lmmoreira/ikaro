# Local run lock

> **When to load:** a local push, `ci:fast`, integration or E2E run prints `no free slot` or `holds e2e.lock`, seems hung, or has to be stopped; database locks are in `docs/LOCK_CATALOG.md`.
> **Tags:** agent-process, infra

Heavy local runs from every worktree, clone and agent session of one developer take turns, so together they do not exhaust the host's memory. **A run that is waiting is working as intended.**

## When you see a wait

1. **Keep waiting on your own process.** There is no limit on the wait, and waiting is not first come, first served.
2. **See who holds it:** `pnpm lock:status` shows each holder's PID, label, worktree and start time.
3. **Never kill another session's holder**, and never kill your own waiting push to "unstick" it.
4. **Never `git push --no-verify`.**
5. **Never delete a lock file.** A new file under the same name is a new lock, so a second heavy run would start beside the first. No lock is ever stale: the kernel frees it when the processes holding it are gone.
6. If a holder has run far longer than its time limit (below), tell the user what `lock:status` shows instead of ending it yourself.

A push with no output for minutes is usually queued, not hung: its log shows the waiting line.

| Line | Meaning |
|---|---|
| `heavy-lock: no free slot, waiting` | Every slot is taken. |
| `local:e2e: another e2e run holds e2e.lock, waiting` | Only one E2E run exists on a machine. This comes before the slot wait, and holds no slot. |
| Either line without `waiting`, and exit 75 | `IKARO_LOCK_NO_WAIT=1` was set; nothing ran. |

## What takes the lock

| Takes a slot | Takes none |
|---|---|
| The `pre-push` hook: `ci:fast`, or `architecture-check` on a docs-only push | `pnpm infra:up`, `pnpm dev` |
| `pnpm ci:fast` | `architecture-check`, lint or type-check run by hand |
| `pnpm local:int` (integration and component specs) | Unit runs of one file, web Vitest |
| `pnpm local:e2e`, which also takes `e2e.lock` | |

A locked command that starts another locked command takes no second slot. `local:e2e` is the exception: never start it from inside a locked run, where it refuses. A direct `jest` integration run or Playwright run is refused outside CI.

## Stopping your own run

Stop it with Ctrl-C, or with `kill -TERM` on the holder PID that `lock:status` shows for **your** worktree. The holder then ends everything it started. Stop the whole command: ending only its `pnpm` process leaves the job running and the slot held.

- **`local:e2e`:** ending the command (Ctrl-C, or stopping its task) is enough. Its holder runs detached and tears the stack down. After a `kill -9` of the holder the containers stay until the next run removes them.
- **Never `kill -9` a holder.** Its time limit is lost, and the slot stays held while the command lives. If every wrapper is killed and Jest survives, the slot reads free while Jest still runs.
- Never `pkill -f`: it can match your own shell. List PIDs and kill those.

## Time limits and settings

| Setting | Default | Effect |
|---|---|---|
| `IKARO_LOCK_TIMEOUT` | 1800 s; `local:e2e` 3600 s; `--ui` and `--debug` 900 s | How long one locked run may take once it has a slot. Past it the run is ended, exit 124. |
| `IKARO_LOCK_CLEANUP_TIMEOUT` | 120 s | How long an E2E teardown may take, on top of the run's limit. |
| `IKARO_LOCK_SLOTS` | 1 | How many heavy runs may go together. Slots count runs, not memory. With 2, `ci:fast` and `local:e2e` in one checkout can fail at random. |
| `IKARO_LOCK_NO_WAIT` | unset | `1`: exit 75 at once instead of waiting. |

## Lock files

- Slots: `~/.cache/ikaro/heavy-<n>.lock`; `IKARO_LOCK_DIR` moves them. A holder records its PID, start time, label, worktree and since-when in the file.
- E2E: `~/.cache/ikaro/e2e.lock`, the same whatever `IKARO_LOCK_DIR` says.
- Two OS users on one machine are not covered.

## Changing the lock scripts

Run `pnpm heavy-lock:test` (CI runs it too). The specs use temporary lock directories, so they never touch a real run, but they fake `docker` and most of `pnpm`. A change to waiting, stopping or teardown is also tried live, on the scenarios it can affect:

| Scenario | Expected |
|---|---|
| `kill -9` of the whole `local:e2e` command | Torn down, `e2e.lock` free |
| `kill -9` of the e2e holder while a second run waits | The second run removes the leftovers and runs |
| `kill -9` of the e2e watcher, or cancelling a waiting run | The running one is not affected |
| `kill -9` of both holder and watcher | Containers stay and the slot stays held while the orphaned job lives; the next run recovers |
| Ctrl-C, or a short `IKARO_LOCK_TIMEOUT` | Torn down, exit 130 or 124 |
| One app exits at startup | The run fails at once, names the app and tears down |
| A dev stack is running or stopped | Refused, and its data is untouched |
| `local:int`: `TERM` to `pnpm` only, or `kill -9` of the holder only | The job goes on and the slot stays held |
| `local:int`: `kill -9` of the whole tree | Slot free |
| `local:int`: `kill -9` of everything but Jest | Slot free while Jest runs (known limit) |
| Two runs at once, with 1 slot and with 2 | They take turns, or run together; `pnpm lock:status` shows every holder |

The lock is `scripts/heavy-lock.sh`, used by `.githooks/pre-push`, `scripts/local-int.sh` and `scripts/local-e2e.sh`; `scripts/heavy-lock-guard.cjs` is what refuses a direct run. Running E2E itself: `docs/TESTING_STRATEGY.md` § Running Playwright locally.
