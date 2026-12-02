# TD71 — Local Cron Scheduler

## Status

- **Type**: Technical Debt / Developer Experience
- **Priority**: Medium (scheduled behavior is awkward to exercise in local development).
- **Context**: Local infrastructure, Pub/Sub triggers and scheduler configuration.
- **Created**: 2026-12-02
- **Discovered**: Local testing of the billing page and its asynchronous jobs.
- **State**: Ready for story discovery; implementation decisions and verification are locked there.
- **Related**: `infra/terraform/modules/scheduler/main.tf`, `docs/RUNBOOKS.md` § A scheduled job did not run, `docs/TESTING_STRATEGY.md` § Testing the billing provider.

## Problem

Local development runs a Pub/Sub emulator and the backend consumes registered triggers in pull mode. Manual requests such as `apps/backend/http/billing/cron.http` publish individual cron triggers, but they do not provide the recurring ticks Cloud Scheduler supplies in deployed environments. Developers testing time-dependent behavior must know and invoke each relevant job themselves. In particular, the billing status sweep and charge-issuance jobs need separate triggers; an exempt subscription is deliberately skipped by billing jobs.

The deployment schedule is defined in `infra/terraform/modules/scheduler/main.tf`: 14 jobs use UTC and the outbox relay cadence is supplied by a variable. Production pauses the billing jobs pending launch, while staging's paused-job list differs. A hardcoded local copy can silently drift, and running every job has effects including retention deletion. The goal is a deliberate, observable local developer workflow, not a change to deployed scheduling.

## Chosen approach (decided in this session)

Provide an optional local-only scheduler that publishes the existing cron triggers through the local Pub/Sub path, follows the deployed schedule definitions without a manually maintained second schedule, and also supports a convenient manual run of a selected job. Story discovery must resolve the simplest maintainable way to derive the effective schedule, including the variable-driven outbox cadence, and choose/document the local policy for paused jobs and destructive jobs. It must not assume that a successful publish proves a consumer completed its work.

### TD71 — Schedule cron triggers in local development

**Agent:** backend-ts + devops
**Complexity:** M
**Docs to load:** `docs/ENGINEERING_RULES_BACKEND.md` § Adding a cron-published event; `docs/TESTING_STRATEGY.md` § Testing the billing provider; `docs/RUNBOOKS.md` § A scheduled job did not run; `infra/terraform/README.md` § Layout.
**Dependencies:** none
**Pattern:** Local scheduler adapter publishing existing Pub/Sub triggers; one authoritative schedule definition.

**Description:**
Add an opt-in development workflow that schedules the existing GCP cron trigger set locally at its corresponding UTC cadence, publishes the same empty trigger messages to the Pub/Sub emulator, and makes each selected job easy to trigger on demand. Use the existing trigger consumers and preserve their asynchronous semantics. Do not send messages to a real GCP project or enable the runner in staging or production. Surface enough information to distinguish a scheduled or manual publish, a publication failure, and the separate consumer outcome when available. Define startup, shutdown and recovery behavior for a stopped emulator or backend without claiming Cloud Scheduler delivery guarantees. The real Terraform configuration includes a variable-driven outbox schedule and environment-specific paused jobs; discovery must resolve the authoritative source, effective local values, and whether paused and retention jobs run by default, without silently maintaining a second schedule. The billing dev clock is process-wide; document whether advancing it changes job due times and ensure the behavior is explicit.

**Backend HTTP surface:** Reuse existing trigger routes if selected by discovery; no new route assumed.
**New migration / i18n keys / env vars / feature flags:** None decided; discovery identifies any local-only configuration needed.

**Files to create/modify:**
- `infra/terraform/modules/scheduler/main.tf` (verify-only source of job names and cadences).
- `infra/terraform/modules/scheduler/variables.tf` (verify-only variable-driven cadence).
- `docker/docker-compose.yml` and `package.json` (candidate local lifecycle integration; discovery confirms).
- `apps/backend/http/billing/cron.http` (verify-only existing manual trigger convention).
- `docs/TESTING_STRATEGY.md` and `docs/RUNBOOKS.md` (update local usage and limits as appropriate).
- New runner and tests: paths and implementation selected during story discovery.

**Acceptance criteria — product:**
- [ ] A developer can opt into starting and stopping recurring local cron triggers and can run a named job immediately without hand-building authenticated requests.
- [ ] The full supported job set and UTC cadences agree with the authoritative schedule, including the effective outbox cadence; the selected handling of paused jobs and retention jobs is visible and documented.
- [ ] The workflow reports publication success or failure and explains how to check asynchronous consumer completion; it does not present a publish as a completed job.
- [ ] The runner targets only local development and cannot publish to a real GCP project; starting the normal stack without opting in does not start scheduled jobs.
- [ ] Documentation explains prerequisites, manual operation, the relationship to the dev clock, and that exempt billing subscriptions are skipped.

**Acceptance criteria — technical:**
- Unit:
  - [ ] Named tests cover schedule parity, UTC and the variable-driven cadence, paused/destructive-job policy, manual job selection, and rejection of non-local targets.
  - [ ] Named tests cover publish failure reporting and shutdown/restart behavior selected at discovery.
- Integration:
  - [ ] An emulator-backed test publishes a selected trigger and observes its registered consumer's effect; a separate case demonstrates that publication alone is not consumer completion.
  - [ ] A test proves that the runner refuses a non-local target and does not publish when not enabled.
- Tenant isolation: not applicable to the scheduler; triggers carry no tenant ID and existing jobs own tenant scoping.
- E2E: none — emulator integration covers the scheduler-to-consumer path.
- [ ] Coverage ≥80% on changed code; applicable type-check and lint clean.
- [ ] Before merge review, run the local scheduler against the emulator and record the observed trigger and consumer outcome; verify no deployed scheduler resources or permissions changed.
