# Ikaro

Vertical SaaS for local service businesses — booking, loyalty, and branded microsites. Car wash is the flagship example vertical (see seed data below). Brazilian market (pt-BR / BRL).

## Quick Start

Five commands to get the full stack running locally:

```bash
# 1. Install dependencies
pnpm install

# 2. Start infrastructure (PostgreSQL, Pub/Sub emulator, GCS emulator, MailHog)
pnpm infra:up

# 3. Copy environment files
cp apps/backend/.env.example apps/backend/.env
cp apps/bff/.env.example     apps/bff/.env
cp apps/web/.env.example     apps/web/.env.local

# 4. Run database migrations
pnpm db:migrate

# 5. Start all services in parallel (backend :3001, BFF :3002, web :3000)
pnpm dev
```

## Services

| Service | URL | Description |
|---------|-----|-------------|
| Web (Next.js) | http://localhost:3000 | Hotsite + Dashboard |
| BFF (NestJS) | http://localhost:3002/v1 | Backend-for-Frontend API |
| Backend (NestJS) | http://localhost:3001 | Internal domain service |
| MailHog | http://localhost:8025 | Email preview UI |
| Pub/Sub emulator | http://localhost:8085 | GCP Pub/Sub (local) |
| GCS emulator | http://localhost:4443 | GCS storage (local) |
| PostgreSQL | localhost:5432 | Database `ikaro`, user `ikaro` |

## VS Code Setup

Open the project — VS Code will prompt **"Do you want to install the recommended extensions?"**. Click **Install All**.

The `.vscode/settings.json` is pre-configured for:

| Setting | Value |
|---|---|
| Format on save | Prettier (matches CI gate) |
| ESLint auto-fix on save | enabled |
| TypeScript version | workspace v6 (not VS Code's bundled) |
| Ruler | 100 chars (matches `printWidth`) |
| Tailwind IntelliSense | CVA + clsx class regex enabled |
| Jest runner | `pnpm --filter @ikaro/backend test` |
| Coverage gutters | reads `apps/backend/coverage/lcov.info` |

**REST Client** (`humao.rest-client`) — test backend endpoints directly from VS Code without leaving the editor:

1. Install the extension (included in the recommended list above)
2. Start the app: `pnpm infra:up && pnpm dev`
3. Open any `.http` file under `apps/backend/http/`
4. Select the **`local`** environment from the VS Code status bar (bottom-right corner)
5. Click **"Send Request"** above any request block — the response appears in a split panel

For example:

```
apps/backend/http/
└── platform/
    └── internal-tenants.http   ← UC-024: provision tenant (all scenarios)
```

Each `.http` file covers the full scenario set for a resource: happy path, 4xx errors, edge cases. The `PLATFORM_ADMIN_KEY` is read automatically from your `apps/backend/.env` — nothing is hard-coded.

> Add a new `.http` file for every new endpoint you implement. Follow the existing file as a template.

**SonarLint connected mode** (mirrors the CI SonarCloud gate):
1. Install the `SonarLint` extension
2. `F1` → **"SonarLint: Connect to SonarCloud"** → sign in with GitHub
3. VS Code will automatically bind to the `lmmoreira_ikaro` project

**Database explorer** (`vscode-database-client2`): add a connection to `localhost:5432` with user/pass `ikaro` / `ikaro` (database `ikaro`) after running `pnpm infra:up`.

## Local CI (run before opening a PR)

Run the fast checks and the specs you touched; CI runs the full integration suites, the image builds and the scans.

```bash
pnpm ci:fast    # ~60s warm / ~90s cold — lint + prettier + type-check + architecture-check + unit tests
                # Runs automatically on every git push (pre-push hook)

pnpm local:int backend <path>   # integration specs, one run at a time on this machine (bff too)
```

**Enable the pre-push hook once** after cloning:

```bash
git config core.hooksPath .githooks
```

## Monitoring CI checks after a push

After pushing a branch or opening a PR, run this script to wait for all GitHub CI checks to complete and get a one-line result:

```bash
bash scripts/pr-round-status.sh
```

It auto-detects the open PR for the current branch, waits for checks to queue, polls every 30 s, and prints either:

```
✅ All 13 CI checks passed on PR #62.
```
```
❌ 2 of 13 CI checks failed on PR #62 — please verify: ESLint, SonarCloud Analysis
```

**Running inside Claude** — prefix the command with `!` so the output lands directly in the conversation:

```
! bash scripts/pr-round-status.sh
```

Claude reads the result and acts on any failures immediately, without needing polling loops in the session.

The same script also optionally waits for a Codex `/pr-review` comment and/or a CodeRabbit comment (`--wait-codex --wait-coderabbit --since <ISO8601>`) — this is what the `/pr-land` skill uses to batch every actor's findings into one fix-and-push per round instead of reacting to each one separately. See `scripts/pr-round-status.sh --help`.

## Common Commands

```bash
pnpm lint          # ESLint across all workspaces
pnpm type-check    # tsc --noEmit across all workspaces
pnpm test          # Jest unit tests across all workspaces
pnpm format        # Prettier across all workspaces

pnpm infra:down    # Stop all infrastructure containers
pnpm db:revert     # Revert last migration
```

## Triggering Cron Jobs Locally

Cron jobs run in prod via Cloud Scheduler → Pub/Sub → the shared `/pubsub/push` receiver (M17-S03) — the backend has no public endpoint Scheduler calls directly. Locally, one `POST /cron/<name>` endpoint per scheduled job publishes the same trigger (see the `cron*.http` files under `apps/backend/http/`; three examples below). Each publishes onto the Pub/Sub emulator's trigger channel, protected by `InternalApiGuard` (send `X-Internal-Key`, matching `INTERNAL_API_KEY` in `apps/backend/.env`). The shell does not read `.env` files automatically — export the value first, or the header will be sent empty and the request will fail authentication:

```bash
export INTERNAL_API_KEY='<value from apps/backend/.env>'

curl -X POST -H "X-Internal-Key: $INTERNAL_API_KEY" http://localhost:3001/cron/reminders               # booking + admin-digest reminders (30-min window)
curl -X POST -H "X-Internal-Key: $INTERNAL_API_KEY" http://localhost:3001/cron/loyalty-expiry           # daily points expiry
curl -X POST -H "X-Internal-Key: $INTERNAL_API_KEY" http://localhost:3001/cron/loyalty-expiry-warning    # weekly expiry-warning notification
```

These endpoints publish the trigger and return `{ "ok": true }` immediately — they do **not** wait for the underlying job to finish. Requires the Pub/Sub emulator running (`pnpm infra:up`); the pull-mode consumer processes the trigger asynchronously moments later. Check the backend logs for `trigger received by <consumer>` to confirm dispatch.

## Seed Data (local dev)

After running migrations, seed the database with four tenants and realistic test data:

```bash
pnpm db:seed
```

| Tenant | Slug | Admin email | `google_oauth_id` |
|--------|------|-------------|-------------------|
| Ikaro | `ikaro` | admin@ikaro.com | `google-sub-admin-ikaro` |
| Lavacar BeloAuto | `lavacar-beloauto` | admin@lavacar.com.br | `google-sub-admin-a` |
| AutoSpa Premium | `autospa-premium` | admin@autospa.com.br | `google-sub-admin-b` |
| Equipe E2E | `equipe-e2e` | admin@equipe-e2e.com.br | `google-sub-admin-team` |

`equipe-e2e` exists for the E2E team-list specs only (the team page shows the first 100 members, and the booking specs fill the other tenants' lists).

Staff (Lavacar BeloAuto): `funcionario@lavacar.com.br` — `google-sub-worker-a`

Test customer: `cliente@email.com.br` — `google-sub-customer-a`
(exists in **Lavacar BeloAuto and AutoSpa Premium** as separate rows — multi-tenancy invariant test)

Bookings seeded for Lavacar BeloAuto: 1 PENDING, 1 APPROVED (tomorrow), 1 COMPLETED (last week)
Loyalty: 10 pts earned on the completed booking (balance > 0 on first login)

## Architecture

```
apps/
  backend/   NestJS modular monolith (port 3001)
  bff/       NestJS Backend-for-Frontend (port 3002)
  web/       Next.js 16 — hotsite + dashboard (port 3000)
packages/
  types/     Shared TypeScript DTOs
  config/    Shared ESLint, TypeScript, Prettier configs
  ...        and others (i18n, validation, observability, …); see packages/
```

See `docs/` for full architecture documentation and `plan/` for the implementation roadmap.

## Requirements

- Node.js ≥ 22.12
- pnpm ≥ 11
- Docker (for local infrastructure)
