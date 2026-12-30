# M17 — Cloud Deploy: GCP Infrastructure, CI/CD, Hardening & Observability

**Phase:** Cloud ☁️ — GCP + Cloudflare charges begin in Wave 1
**Goal:** The platform runs on GCP behind Cloudflare with fully automated trunk-based CI/CD: every merge to `main` auto-deploys to staging; production is promoted behind a single manual approval — same git SHA, the same image SHA promoted for backend, BFF and web (web no longer needs a per-environment rebuild, see D8). Terraform lives in this repo (`infra/terraform/`) with its own pipeline. Database migrations run as a dedicated pipeline stage (Cloud Run Job) separate from app deploys. Observability covers all three pillars (logs, metrics, traces) via OpenTelemetry + a collector sidecar — vendor-neutral instrumentation, GCP-managed storage, zero VMs.
**Depends on:** M13 (dashboard frontend complete)
**Supersedes:** M14, M15, M16 (all stories reconciled against the implemented codebase as of 2026-07-07 and merged here; the original files have since been deleted and stay recoverable from git history)

> **Note:** this milestone predates `docs/STORY_SCHEMA.md`. Its stories use a single `**Acceptance criteria:**` block, put `**Dependencies:**` at the end, and carry no `**Pattern:**` or `**Files to create/modify:**` fields. `/story-discovery` writes those fields into a story before it is implemented; until then `/run-batch` cannot file-overlap-check an M17 story.

---

## 0. Decisions Log (agreed 2026-07-07 — do not re-litigate; raise a doc bug if code contradicts these)

| # | Decision | Rationale |
|---|---|---|
| D1 | **Cloud Run for everything** — backend, BFF, web as services; migrations as a Cloud Run Job. **No Cloud Functions/lambdas, no VMs** for application workloads. **Narrow exception (TD32, 2026-07-24; TD34 control-plane handoff):** a single minimal, on-demand `e2-micro` relay VM (`modules/relay-vm`) runs inside each target environment solely to give an authorized human IAP-only network access to VPC-internal resources (Cloud SQL's private IP, the ingress-internal backend). Its state, identity attachment, and `create_relay_vm` toggle are owned exclusively by the separately protected Foundation root; it runs no application code, defaults off, and is destroyed after each session — infrastructure-access tooling, not a compute workload. D1's actual intent (no rewriting app services into VMs/functions) is untouched. | Existing Dockerfiles run as-is; scale-to-zero gives lambda economics without rewriting NestJS/Next.js into function handlers. |
| D2 | **Pub/Sub push subscriptions** in cloud (adapter gains a push-receiver mode; streaming pull stays for local emulator). | The current adapter uses streaming pull (`subscription.on('message')`) which requires an always-on instance. Push = true scale-to-zero in both envs, Pub/Sub-managed retry/DLQ, OIDC-authenticated delivery. |
| D3 | **Cron via Cloud Scheduler → Pub/Sub → push**, dispatched through the *same* shared `/pubsub/push` receiver as domain events (D2) — not a separate guard on the `/cron/*` controllers. Cron ticks travel on a distinct trigger channel (not a `DomainEvent`), since a tick has no real `tenantId`. `/cron/*` controllers become thin publishers, kept for local/manual triggering only. | Scheduler cannot reach an internal-ingress Cloud Run service over HTTP; Pub/Sub push can. One push-guarded endpoint instead of three keeps the OIDC-guard surface minimal and local dev/prod on one code path (2026-07-09 discovery, see S03). `CRON_SECRET` on the BFF becomes unused in cloud. |
| D4 | **Backend is internal-ingress only.** No public URL, no Cloud Armor + IAP stack (old M15-S12 is cut). | Four layers protect operator provisioning: internal ingress (network) + relay service-account IAM identity + `InternalApiGuard` shared secret (M115-S03) + `PLATFORM_ADMIN_KEY` timing-safe check (M02-S05). **Operator access uses the on-demand IAP relay VM (TD32, 2026-07-24)** — `gcloud run services proxy` does **not** work for this because it remains an external request path. |
| D5 | **Edge (prod only): Cloudflare (DNS/CDN/WAF/SSL, free plan) → GCP Global External ALB with serverless NEGs → web + BFF.** Staging uses raw `*.run.app` URLs (no LB) to stay in budget. | Cloudflare free can't rewrite the Host header, so it cannot point at `*.run.app` directly; the ALB is required for custom domains. Staging LB would add ~$18/mo for no launch value. |
| D6 | **No SA JSON keys anywhere.** CI authenticates via Workload Identity Federation (OIDC). | Keyless = nothing to leak or rotate. Paired with an org policy disabling SA key creation. |
| D7 | **Direct VPC egress** for Cloud Run (no Serverless VPC Access connector). | Connector = always-on billed instances (~$8–15/mo/env); direct egress is GA and free. |
| D8 | **Single Artifact Registry in `ikaro-prod`;** staging deployer has read+write, so the *same image SHA* validated in staging is promoted to prod (backend/BFF/**web**). | Matches docs/INFRASTRUCTURE_SETUP. **Original exception removed 2026-07-22 (`docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`):** web previously needed a per-environment rebuild because `NEXT_PUBLIC_*` vars were inlined into the client bundle at build time. TD29 replaced that with a runtime accessor fed by a root-layout Server Component reading live `process.env` — web now builds once like every other service; environment-specific values are Cloud Run runtime env vars (S25/S26), not build args. |
| D9 | **Observability: OTel SDK (OTLP-only in code) → otel-collector sidecar → GCP managed backends** (Cloud Trace, Cloud Monitoring, Cloud Logging). No Grafana VM at launch. Scope (2026-07-08): OTel covers backend + BFF; **web ships no OTel at launch** — its observability is Cloud Run built-in metrics + structured logs. | All 3 pillars from day one at ~$0. The only vendor coupling is one exporter block in the collector YAML — swapping to self-hosted Grafana/Tempo/Loki or another vendor is a config change + `terraform apply`, zero code. |
| D10 | **4 GitHub environments** (`staging`, `production`, `staging-infrastructure`, `production-infrastructure`), not 11. Solo reviewer: repository owner. | One approval covers a whole prod deploy (migrations + 3 services). Per-service environments = 4 approvals per deploy with no security gain for a solo operator. |
| D11 | **Domain: `ikaro.online`** (owned). Browser traffic uses `ikaro.online` (web, hotsites, and `/v1/*` BFF gateway); `bff.ikaro.online` remains an upstream BFF hostname. | Sessions are host-only cookies on `ikaro.online`; `/v1/*` removes browser cookie sharing between hosts. |
| D12 | **Budget: ~$50/month total as a design target, not a hard cap** (staging + prod, pre-traffic). Billing alerts at $25/$50/$75. Security controls may exceed the target with documented rationale (e.g. S36 origin lockdown → worst case ~$52); expensive scaling items (e.g. S46 MCP) stay metrics-gated. | Drives: db-f1-micro both envs at launch (prod upgrades via a tfvars change when the first paying tenant lands), no staging LB, scale-to-zero everywhere, 10% prod trace sampling. Named tradeoff (2026-07-07): shared-core tiers (`db-f1-micro`, `db-g1-small`) are **excluded from the Cloud SQL SLA** — SLA coverage begins at dedicated-core tiers (S13 ladder rung 2); accepted pre-traffic. |
| D13 | **HashiCorp agent-skills** vendored into `.claude/skills/` before any HCL is written. | Terraform authored to HashiCorp's published module/style conventions from day one. |

### Anti-lock-in guardrails (enforced across all stories)
1. Application code never imports `@google-cloud/*` outside an adapter in an `infrastructure/` layer (the Pub/Sub and GCS adapters are the only existing cases — keep it that way).
2. Telemetry leaves the app **only** as OTLP or structured-JSON stdout. Vendor exporters live exclusively in the collector config.
3. No Pub/Sub-exclusive features (ordering keys, exactly-once) without a `PORTABILITY:` comment in the adapter.
4. Postgres stays plain Postgres — no Cloud SQL-specific extensions.

### Portability ledger (what is GCP-specific, what the boundary is, and why we accepted it)

| Decision | GCP-specific part | Portable boundary | Migration cost | Accepted because |
|---|---|---|---|---|
| Pub/Sub push (D2) | topics/subs/DLQ/OIDC push | `IEventBus` port + one adapter + push guard | ~weeks (new adapter, e.g. Service Bus/SNS-SQS) | port confines damage; push is the only $0-idle option |
| Cloud Run (D1) | service/job definitions | plain Docker images | ~days (any container runtime) | containers, not Terraform, carry the portability |
| Cloud SQL private networking | PSA peering, auth proxy | plain PostgreSQL 17 + `pg_dump` | ~days | zero engine-specific features (guardrail 4) |
| Cloud Run Jobs (migrations) | job trigger plumbing | `typeorm migration:run` in the image | ~hours (any runner with DB access) | trivial surface |
| Cloud Monitoring/Trace (D9) | dashboards, alert policies, exporter YAML block | OTLP + collector config + structured stdout | ~days (swap exporter, rebuild dashboards) | dashboards are cheap; instrumentation is the expensive part and stays portable |
| Secret Manager | secret refs in Cloud Run | env-var contract in `env.validation.ts` | ~hours | apps read env vars, not SM APIs |
| WIF / IAM | bindings | OIDC federation concept (exists on AWS/Azure) | rework, concepts map 1:1 | keyless > portable-but-leakable keys |
| Cloudflare (core: DNS/CDN/WAF) | none (cloud-neutral) | — | zero | fronts any origin |
| Cloudflare for SaaS (S40) | custom-hostname + cert issuance API | tenant `custom_domain` data + verification port live in the app | ~days (Fastly/edge equivalent, or ALB certs per domain) | custom-hostname SSL is inherently edge-provider-specific; accepted |
| Brevo (was SendGrid — switched 2026-07-15, S10: SendGrid rejected the account during compliance vetting, and had separately retired its free plan) | delivery API (SMTP relay) | M11 email port — provider-specific types confined to its adapter (`EMAIL_ADAPTER=brevo`) | ~hours (SES/Resend/Mailgun/SMTP adapter) | port already exists; cheapest swap in the stack |
| Cloud SQL Connector (TD33 — verified TLS, replaces `rejectUnauthorized: false`) | `@google-cloud/cloud-sql-connector` (ephemeral cert fetch/rotation via Cloud SQL Admin API) | confined to `shared/infrastructure/database/cloud-sql-connector.adapter.ts` — one adapter, mirrors the event-bus/GCS adapter pattern (guardrail #1) | ~hours (swap for the target provider's equivalent — e.g. RDS IAM auth's connector — or fall back to manual TLS + pinned CA cert) | closes a real MITM gap (server-cert verification) using a thin, swappable dependency; `pg`'s own `stream` config option is the generic seam, not a Cloud SQL-specific driver fork |

---

## 1. Target Architecture

```
                         ┌────────────────────────── PROD ───────────────────────────┐
 Internet ──► Cloudflare │ (DNS · CDN · WAF · DDoS · Universal SSL — free plan)      │
                  │      └────────────────────────────────────────────────────────────┘
                  ▼
        GCP Global External ALB  (serverless NEGs; Cloud Armor origin lockdown: allow only Cloudflare IPs)
            │ ikaro.online              │ bff.ikaro.online
            ▼                           ▼
        Cloud Run: ikaro-web        Cloud Run: ikaro-bff          (both scale-to-zero)
                                        │ VPC direct egress + InternalApiGuard
                                        ▼
                                Cloud Run: ikaro-backend  (ingress: internal-only, scale-to-zero)
                                    │            │                    ▲
                       private IP   │            │ publish            │ OIDC push (events + cron)
                                    ▼            ▼                    │
                             Cloud SQL PG17   Pub/Sub topics ──► push subscriptions (+ DLQs)
                             (private, SSL)        ▲
                                                   │ publish
 GCS buckets (uploads private / hotsite public)  Cloud Scheduler (cron → Pub/Sub)
 Secret Manager (all secrets)                    Cloud Run Job: ikaro-migrate (CI-triggered)

 Each Cloud Run service = app container + otel-collector sidecar (OTLP in → Cloud Trace/Monitoring out)
 Logs: structured JSON stdout → Cloud Logging (automatic). CI → GCP: Workload Identity Federation.
 STAGING: same minus Cloudflare/ALB — services on *.run.app URLs (web public, backend internal).
```

**Updated (M17-S13):** the Cloud SQL box originally read PG15; the engine was bumped to PostgreSQL 17 in S13 (`infra/terraform/modules/database/main.tf`, `POSTGRES_17`).

**Updated (`TD38`, staging):** BFF is no longer public in staging — `INGRESS_TRAFFIC_INTERNAL_ONLY`,
`allUsers` public invoker grant removed. The only caller is `ikaro-web`'s IAM-authenticated
server-side call (plus an app-layer shared-secret guard). See
`archive/td/TD38-BFF-CLIENT-IP-RESOLUTION-BROKEN-BY-SAME-ORIGIN-GATEWAY.md`. Prod is unchanged (Story B,
not yet done) — still `INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER` with BFF reachable via the ALB.

### Hostnames & URLs

| Env | web | BFF | backend |
|---|---|---|---|
| staging | `https://ikaro-web-<hash>-rj.a.run.app` | `https://ikaro-bff-<hash>-rj.a.run.app` (internal-only as of TD38 — not publicly reachable despite the `*.run.app` hostname existing) | internal only |
| prod | `https://ikaro.online` | `https://bff.ikaro.online` (still public — Story B pending) | internal only |

> **Staging cookie caveat (accepted):** web and BFF on `*.run.app` are different *sites* (`run.app` is on the Public Suffix List), so the BFF auth cookie is third-party there. Works in Chrome (current default policy); blocked in Safari/strict modes. Solo-dev testing on Chrome is fine. Escape hatch if it ever blocks work: instantiate the edge module for staging (+~$18/mo) — config-only.

### Cost model (pre-traffic estimate)

| Item | Staging | Prod |
|---|---|---|
| Cloud SQL db-f1-micro + 10GB | ~$9 | ~$9 (upgrade path: `db_tier` var → `db-g1-small` ~$26) |
| Cloud Run ×3 + sidecars (scale-to-zero) | ~$0–2 | ~$0–5 |
| Global ALB forwarding rule | — | ~$18 |
| Pub/Sub, GCS, Secret Manager, Scheduler | <$1 | <$2 |
| Cloud Logging/Trace/Monitoring (free tiers) | ~$0 | ~$0–3 |
| Cloudflare free plan | — | $0 |
| Cloud Armor origin lockdown (S36, prod from go-live) | — | ~$6–8 |
| **Total ≈ $10–12** | | **≈ $34–45** |

---

## 2. Security Model (read before implementing any story)

| Surface | Control |
|---|---|
| Human access (dev/operator) | Google account + **2FA enforced**; `gcloud auth login`; per-resource IAM. **No permanent bastion** — VPC-internal access (Cloud SQL, ingress-internal Cloud Run) goes through an on-demand IAP relay VM (`modules/relay-vm`, TD32) created by a reviewed Foundation PR plus protected Foundation apply, then destroyed the same way after each session. The VM stays in the target environment's VPC; only its Terraform control plane is Foundation-owned. IAP tunnel access is logged as the human; Secret Manager reads and Cloud SQL IAM logins are logged as the relay VM service account. Metadata-token issuance and in-VM shell activity are not Cloud Audit Log events. |
| Developer → Cloud SQL | Cloud SQL Auth Proxy (IAM-authenticated, TLS) run from inside the on-demand IAP relay VM (TD32): `gcloud compute ssh --tunnel-through-iap`, then `cloud-sql-proxy --private-ip --auto-iam-authn`. DB has no public IP — a dev laptop alone has no network-layer path to the private IP without the relay VM (confirmed by a real connection attempt, TD32). |
| Developer → internal backend | From inside the on-demand IAP relay VM (TD32): a correctly-audienced identity token minted by the VM's own attached service account via the GCE metadata server (not `gcloud auth print-identity-token` — the relay VM has no reachable install path for the gcloud CLI, no external IP + no Cloud NAT, redesigned 2026-07-24) + a direct call to the backend's `*.a.run.app` URL — reachable because the relay VM is inside the VPC and Private Google Access classifies its traffic as internal-origin. `gcloud run services proxy` does **not** work for this (confirmed by a real attempt, TD32): it still sends the request over the same public path a browser or `curl` would, so `ingress: internal` blocks it regardless of IAM validity. Used for tenant provisioning (UC-024). |
| CI → GCP | Workload Identity Federation scoped to `repository == lmmoreira/ikaro` + branch conditions. Zero long-lived keys; org policy blocks SA key creation. |
| BFF → backend | VPC direct egress (**`ALL_TRAFFIC`** — `*.run.app` resolves to public IPs; private-ranges-only egress would bypass the VPC and internal ingress would reject the call) → internal ingress + Cloud Run IAM ID token (S47) + `InternalApiGuard` (`INTERNAL_API_KEY`, M115-S03). |
| Web → BFF | VPC direct egress → internal ingress (or IAM-gated LB reachability, per S53's resolved ALB tradeoff) + Cloud Run IAM ID token + app-layer `X-Web-Internal-Key` shared secret (`WebOnlyGuard`, mirrors `InternalApiGuard` exactly) — TD38. BFF's `allUsers` public invoker grant removed; BFF trusts a forwarded `X-Real-Client-Ip` header from `ikaro-web` (the one genuinely trustworthy browser→web hop) instead of guessing from CF-Connecting-IP/XFF. Staging: done, live-verified 2026-08-01. Prod: S53. |
| Pub/Sub → backend | Push with Google-signed **OIDC token**; backend guard verifies issuer, audience, and the invoker SA email. |
| Secrets | Secret Manager only. Values **never** in Terraform state, tfvars, git, or CI logs — **no exceptions** (decision revised 2026-07-07: an earlier draft had Terraform generate `db-password`; rejected because `tf-planner` credentials are PR-mintable and read state, so any secret in state is readable from a tampered PR workflow). Terraform creates secret containers + IAM only; all values — including the DB password — are populated via the tightly-scoped activation runbooks (S27/S37). Runtime injection via secret references. |
| Edge | Cloudflare proxy (DDoS/WAF) in front of ALB; Cloud Armor rule restricting the ALB to Cloudflare IP ranges, enabled at go-live (M17-S36). |
| Dev-auth bypass | `ENABLE_DEV_AUTH=true` only in staging; BFF refuses to start with it when `APP_ENV=production` (M17-S06 — `APP_ENV`, not `NODE_ENV`: both cloud envs build with `NODE_ENV=production`). |
| Tenant provisioning | IAP relay VM inside the VPC + relay service-account IAM identity + `INTERNAL_API_KEY` + `PLATFORM_ADMIN_KEY` (timing-safe, sent via `X-Platform-Admin-Key`). No backend rate limit is currently enforced; the bundled `/usr/local/bin/provision-tenant.sh` script supplies the headers and request body. |
| IAM bindings in Terraform | Every `google_*_iam_member`/`_binding`/`_policy` resource must carry an explicit, deliberately-reviewed `member`/`members` value — never `allUsers`/`allAuthenticatedUsers`/an external-domain principal without that being the specific point of the resource (e.g. `modules/storage`'s public hotsite bucket, M17-S14). Do not assume an org-level policy will catch a mistake — current org-policy state lives in the gitignored, operator-local `docs/BOOTSTRAP_LOG.md`, not in this repo's public history. |

---

## 3. Waves Overview

| Wave | Stories | Theme | Cloud cost? |
|---|---|---|---|
| 0 | S01–S06, S30, S32, S47, S52 | App prerequisites (all local, no accounts needed) | No |
| 1 | S07–S10, S48 | Accounts & Day-0 bootstrap (GCP, Cloudflare, OAuth, Brevo) + legacy-doc banners | Starts |
| 2 | S11–S22 | Terraform: modules + staging/prod envs | Yes |
| 3 | S23–S26 | Pipelines: infra, staging deploy, prod promote | Yes |
| 4 | S27, S28 (Cut) | Staging live + E2E against staging | Yes |
| 5 | S29 (Cut), S31, S33–S36, S49–S50, S54–S56 | Hardening + observability + DR & governance | Yes |
| 6 | S53, S37 | Production go-live | Yes |
| 7 | S38–S46, S51 | Post-launch product: custom domains, edge caching, photo cost/LGPD controls, docs refresh, managed connection pooling, LGPD lifecycle | Yes |

Waves are strictly sequential; stories inside a wave may run in the listed order (some are parallelizable — noted per story). Every story follows the standard workflow: `/story-discovery M17-SXX` → branch → implement → `/pre-pr` → PR.

> **Living source of truth rule (anti-drift, added 2026-07-07):** until S42 retires this file into the permanent docs, **M17 is the current-truth document** (S48's banners point here). Any story whose implementation diverges from §0–§2 or from its own story text — a changed WIF attribute shape, a different probe timing, a renamed resource — must update this file **in the same PR** (doc gate applies). The legacy docs get one full rewrite at S42, after reality is settled; this file must never be wrong in the meantime.

---

## Wave 0 — App prerequisites (local only)

---

### M17-S01 — Vendor HashiCorp agent-skills for Terraform ✅ Done

**Agent:** `devops`
**Complexity:** S
**Docs to load:** none (external: https://github.com/hashicorp/agent-skills)

**Description:**
Before any HCL is written, vendor HashiCorp's official agent skills into this repo so all Terraform stories are authored to professional conventions (module structure, style guide, plan review discipline).

**Steps:**
1. Clone `hashicorp/agent-skills`; review the available skills and select the Terraform-relevant ones (style/authoring, module structure, plan review — exact set per what the repo ships at implementation time).
2. Copy the selected skill folders into `.claude/skills/<skill-name>/` (vendored copy, not a submodule — pin the upstream commit hash in a `VENDORED_FROM.md` inside each skill folder).
3. Register the skills in `CLAUDE.md` §17 table and add a row to §10: “Writing Terraform / infra code → load the vendored HashiCorp Terraform skills + `plan/M17-CLOUD-DEPLOY.md` §0–§2”.
4. Do NOT modify skill content — vendored verbatim so upstream diffs stay reviewable.

**Acceptance criteria:**
- [ ] Skills appear in the available-skills list of a fresh Claude Code session
- [ ] Each vendored folder contains `VENDORED_FROM.md` with upstream repo URL + commit SHA
- [ ] `CLAUDE.md` §10 and §17 updated (this file edit requires the usual doc-gate approval)
- [ ] No skill content edited

**Dependencies:** none

---

### M17-S02 — Pub/Sub push-receiver mode in the event bus adapter ✅ Done

**Agent:** `backend-ts`
**Complexity:** L
**Docs to load:** `docs/DOMAIN_EVENTS.md`, `docs/ENGINEERING_RULES_BACKEND.md` (event handler rules), `docs/CODE_STANDARDS.md`

**Description:**
`GcpPubSubEventBusAdapter` (`apps/backend/src/shared/infrastructure/event-bus/gcp-pubsub-event-bus.adapter.ts`) consumes via streaming pull, which requires an always-on instance. Add a **push mode**: Pub/Sub POSTs each message to an HTTP endpoint on the backend; the adapter dispatches to the same registered handlers. Pull mode remains for local dev (emulator has full push support limitations; pull is simpler locally).

**What to implement:**
1. **Mode switch:** env `PUBSUB_CONSUMER_MODE=pull|push` (default `pull`; validated in `env.validation.ts`). In `push` mode, `onApplicationBootstrap` does NOT open streaming-pull subscriptions; it only builds the handler registry keyed by subscription name.
2. **Push endpoint:** `POST /pubsub/push` controller in `apps/backend/src/shared/infrastructure/` (composition-only; delegates to the adapter). Pub/Sub push body format:
   ```json
   { "message": { "data": "<base64 envelope>", "messageId": "…", "attributes": {}, "deliveryAttempt": 3 }, "subscription": "projects/<p>/subscriptions/ikaro-BookingCompleted-loyalty" }
   ```
   Decode base64 → the existing event envelope JSON → route to the handler registered for that subscription name (strip the `projects/<p>/subscriptions/` prefix). Return `204` on success (ack); rethrow → `5xx` (nack → Pub/Sub retries → DLQ after max attempts). Handler idempotency via `eventId` dedup already exists in use cases — unchanged.
3. **`PubSubPushGuard`** (new, in `src/shared/guards/`): verifies the `Authorization: Bearer <OIDC>` token Google attaches to push requests — signature against Google JWKS (`https://www.googleapis.com/oauth2/v3/certs`), `iss` = `https://accounts.google.com`, `aud` = the push endpoint URL (env `PUBSUB_PUSH_AUDIENCE`), `email` = expected invoker SA (env `PUBSUB_PUSH_SERVICE_ACCOUNT`) and `email_verified=true`. Use `google-auth-library`'s `OAuth2Client.verifyIdToken` (already a transitive dep of `@google-cloud/pubsub`; add as direct dep). Guard rejects with `403` Problem Detail on any failure. Applied only to `/pubsub/push` (and `/cron/*` after S03). `InternalApiGuard` must exempt this route — it carries an OIDC token, not `INTERNAL_API_KEY`. **No existing exemption pattern to reuse** (discovery, 2026-07-09): `InternalApiGuard` is a global `APP_GUARD` with zero path exemptions today, and `/health/*` currently (incorrectly) requires `X-Internal-Key` too. Add a `@Public()` decorator (`SetMetadata('isPublic', true)`) checked via `Reflector` inside `InternalApiGuard.canActivate()`; apply it to both `HealthController` (closing that pre-existing gap) and `PubSubPushController` (whose real auth is `PubSubPushGuard`, not the shared-secret guard).
4. **Publish-side attribute:** ensure `publish()` sets `eventName` as a message attribute (needed for observability/filtering; verify — add if missing).
5. **`PUBSUB_AUTO_CREATE`:** already env-controlled — in push mode auto-create must be OFF (Terraform pre-provisions everything); assert at bootstrap that `push` + `PUBSUB_AUTO_CREATE=true` is a startup error. **Also (discovery, 2026-07-09):** `APP_ENV !== 'local'` + `PUBSUB_AUTO_CREATE=true` is its own separate startup error, regardless of consumer mode — a pull-mode staging/production env must never auto-create either, since Terraform owns all Pub/Sub resources there once deployed. This is broader than the push-mode check above and doesn't wait on S06's `NODE_ENV`-keyed rules.
6. **Retry/DLQ ownership moves to Pub/Sub in push mode:** the adapter's app-level delivery-attempt logic (`PUBSUB_MAX_DELIVERY_ATTEMPTS`) must be inert in push mode — Pub/Sub's subscription retry policy + dead-letter config (S19) own retries; app-level attempt counting on top would double-dead-letter. Guard: `push` mode ignores the var (log a warning if set) and the handler simply acks (2xx) or nacks (5xx).
7. **`APP_ENV` (moved up from S06 — discovery, 2026-07-09):** add `APP_ENV=local|staging|production` (validated enum, default `local`) to the backend env schema in this story. S06 was already going to introduce this to distinguish staging from prod (`NODE_ENV=production` is shared by both cloud envs and can't make that distinction) — S02 needs it now to gate guard enforcement below without relying on the `NODE_ENV` coincidence. S06 no longer introduces the enum itself (see S06 cross-reference).
8. **Guard enforcement derived from `APP_ENV` (no separate toggle — discovery, 2026-07-09):** `PubSubPushGuard` short-circuits to allow whenever `APP_ENV === 'local'`; OIDC verification only runs when `APP_ENV !== 'local'` (staging/production). No settable override var — nothing to misconfigure, no startup-error rule needed. This is what lets a developer `curl` `/pubsub/push` locally with a hand-built synthetic envelope, without a real Google-signed OIDC token. S03 reuses the same guard (and the same `APP_ENV` derivation) for `/cron/*`.
9. **`PORTABILITY:` comment:** per anti-lock-in guardrail #3 (§0 Decisions Log), add a `PORTABILITY:` comment on the push-mode branch in the adapter, referencing the D2 ledger row — push mode is inherently Pub/Sub-shaped; the `IEventBus` port + this single adapter confine the migration cost.

**Security notes:** the push endpoint is on the internal-ingress backend AND OIDC-verified — two layers. Never trust the `subscription` field for auth (it is attacker-controllable in principle); auth comes exclusively from the OIDC token.

**Testing:** unit tests for the guard (valid/expired/wrong-aud/wrong-email tokens — use a stubbed verifier port so no network); integration test posting a synthetic push envelope through the endpoint with the guard overridden, asserting the correct use case fires; pull-mode integration tests unchanged and still green. Add a 4th row to `docs/ENGINEERING_RULES_BACKEND.md`'s Event Handlers test-wiring table documenting this pattern (push-endpoint integration spec: guard overridden via DI, synthetic envelope posted through supertest) — the existing table only covers handler unit / story integration / controller integration specs.

**Acceptance criteria:**
- [ ] `PUBSUB_CONSUMER_MODE=push` → no streaming pull opened; `POST /pubsub/push` routes messages to the correct handler by subscription name
- [ ] Handler throw → `5xx` response (message will be redelivered); success → `204`
- [ ] Guard rejects: missing token, bad signature, wrong `aud`, wrong SA email → `403` Problem Detail
- [ ] `push` + `PUBSUB_AUTO_CREATE=true` fails startup with a clear error
- [ ] `APP_ENV !== 'local'` + `PUBSUB_AUTO_CREATE=true` fails startup with a clear error, even in pull mode
- [ ] Local dev (`pnpm dev`, emulator) untouched: pull mode default, all existing integration tests pass
- [ ] No `@google-cloud/*` import outside the adapter/guard infrastructure files
- [ ] `APP_ENV` enum (`local|staging|production`, default `local`) validated in backend `env.validation.ts`
- [ ] `/health/*` reachable without `X-Internal-Key` (via `@Public()`); `/pubsub/push` reachable without `X-Internal-Key` but still rejects without a valid OIDC token when `APP_ENV != local`

**Dependencies:** none (parallelizable with S04–S05)

---

### M17-S03 — Cron delivery via Scheduler → Pub/Sub → trigger handlers ✅ Done

**Agent:** `backend-ts`
**Complexity:** M
**Docs to load:** `docs/USE_CASES.md` § UC-018, UC-019, UC-020, M11 IA file, S02 implementation (`PubSubPushGuard`, `PubSubPushController`, `GcpPubSubEventBusAdapter`), `docs/ENGINEERING_RULES_BACKEND.md` § Event Handlers (test-wiring table) + `docs/ENGINEERING_RULES_SHARED.md` § `RequestContext` is HTTP-request-scoped only (`*.job.ts` category)

**Description:**
The cron controllers already exist on the backend (`cron-booking.controller.ts` → `POST /cron/reminders`; `cron-loyalty.controller.ts`) but their in-code comments (“MVP: no auth guard”) are stale — both already sit behind the global `InternalApiGuard`. Rather than bolting `PubSubPushGuard` onto these controllers directly (a second push-consuming code path parallel to S02’s `/pubsub/push`), cron reuses the *same* shared push receiver: Scheduler publishes to a cron topic → push subscription → `/pubsub/push` → routed by subscription name to a trigger handler, exactly like a domain event (2026-07-09 discovery — the original design in this section pointed push subscriptions directly at the cron controllers; corrected here before any Terraform or guard code existed for that shape).

A cron tick is not a domain event, though — it carries no `tenantId` (the job itself fans out across all tenants internally) and no business fact, only “run now.” Modeling it as a `DomainEvent` subclass (even a `tenantId`-optional one) would let a sentinel/fake tenant leak into logging, OTel span attributes, and DLQ payloads that assume every `DomainEvent` carries a real tenant — a real tension with §2 invariant #3 even if scoped to a subclass. Instead, a **third, dedicated port** — `ITriggerBus` (`TRIGGER_BUS` token) — carries `registerTrigger(name, handler)` / `publishTrigger(name)`, mirroring exactly why `IPushableEventBus` is already kept separate from `IEventBus` (`pushable-event-bus.port.ts:3-6`: “not a general event-bus capability every `IEventBus` implementation needs to support”). `GcpPubSubEventBusAdapter` implements all three ports; `app.module.ts` aliases `TRIGGER_BUS` to `EVENT_BUS` via `useExisting`, same pattern as `PUSHABLE_EVENT_BUS` (`app.module.ts:67`). `dispatchPushMessage` checks the trigger map by subscription name before falling into the `DomainEvent`-typed path. Local dev (pull mode) and prod (push mode) both exercise this identical path: the cron controllers become thin publishers (`publishTrigger(...)`) instead of calling jobs directly, so a local `curl` and a real Cloud Scheduler tick run through the exact same wiring — no parallel implementation to drift apart.

`BookingReminderJob` and `AdminScheduleReminderJob` (bundled today under one `/cron/reminders` call) are independent — verified in code: disjoint tenant loops, own `correlationId`, own published event, no shared state or ordering dependency. Same for loyalty’s `ExpirePointsUseCase`/`NotifyExpiringPointsUseCase` (bundled under `cron-loyalty.controller.ts`): disjoint time windows (past-due vs. not-yet-due), no shared state. Each becomes its own trigger handler — satisfies the “handler calls exactly one use case” rule (§7) and gives each independent Pub/Sub retry/DLQ isolation. This also fixes a latent bug in today’s bundled design: if `BookingReminderJob.run()` throws mid-loop, `AdminScheduleReminderJob.run()` never runs at all for that invocation (sequential `await` in one controller method, no isolation).

**Job-pattern unification (2026-07-09 discovery):** `docs/ENGINEERING_RULES_SHARED.md` § RequestContext, which already documents “Cron jobs (`*.job.ts`)” as a distinct invocation-context category (alongside event handlers) — but only `booking/application/jobs/` actually follows it; loyalty’s two cron-triggered pieces are named/located like ordinary use cases even though neither `findExpiringBefore(date)` nor `findExpiringSoon(from, to)` takes a `tenantId` (both are already genuine cross-tenant fan-out queries, architecturally identical to the booking jobs’ `tenantPort.findAllActive()` loop — they’re shaped like jobs today, just misnamed). Blast radius checked: `ExpirePointsUseCase`/`NotifyExpiringPointsUseCase` are referenced only in `loyalty.module.ts` and `cron-loyalty.controller.ts` — both already being touched by this story. Rename and relocate to match booking’s flat-file layout exactly, including the injectable-clock signature:
- `application/use-cases/expire-points/expire-points.use-case.ts` → `application/jobs/expire-points.job.ts`, class `ExpirePointsUseCase` → `ExpirePointsJob`, `execute()` → `run(now: Date = new Date())`
- `application/use-cases/notify-expiring-points/notify-expiring-points.use-case.ts` → `application/jobs/notify-expiring-points.job.ts`, class `NotifyExpiringPointsUseCase` → `NotifyExpiringPointsJob`, `execute(warningDays?)` → `run(now: Date = new Date(), warningDays?: number)`

**What to implement:**
1. **`ITriggerBus` port + adapter:** new port (`registerTrigger(name: string, handler: () => Promise<void>)`, `publishTrigger(name: string)`), implemented by `GcpPubSubEventBusAdapter`, aliased via `useExisting` in `app.module.ts` (mirrors `PUSHABLE_EVENT_BUS`). `dispatchPushMessage` checks the trigger map by subscription name before the `DomainEvent`-typed path. Local pull mode: `onApplicationBootstrap` opens a pull subscription per registered trigger the same way it does per domain-event subscription.
2. **Job-pattern unification:** rename/relocate/re-parameterize `ExpirePointsUseCase`→`ExpirePointsJob` and `NotifyExpiringPointsUseCase`→`NotifyExpiringPointsJob` per above, update `loyalty.module.ts` registration and both jobs’ spec files.
3. **Four trigger handlers** (one job each; `handle()` calls it and rethrows, zero domain logic):
   - `BookingReminderTriggerHandler` (trigger `cron-reminders`, consumer `booking-reminder`) → `bookingReminderJob.run()`
   - `AdminScheduleReminderTriggerHandler` (trigger `cron-reminders`, consumer `booking-admin-schedule-reminder`) → `adminScheduleReminderJob.run()`
   - `ExpirePointsTriggerHandler` (trigger `cron-loyalty-expiry`, consumer `loyalty-expire-points`) → `expirePointsJob.run()`
   - `NotifyExpiringPointsTriggerHandler` (trigger `cron-loyalty-expiry-warning`, consumer `loyalty-notify-expiring-points`) → `notifyExpiringPointsJob.run()`

   **Loyalty gets two distinct triggers, not one (2026-07-09 discovery, mid-implementation):** the pre-M17 docs (`docs/DOMAIN_EVENTS.md`) had actual point expiry running **daily** (02:00 UTC) and the expiry-*warning* running **weekly** (Mondays 06:00 UTC) — two different Scheduler jobs. An earlier draft of this story and of S21 collapsed both onto one weekly trigger, which would have silently regressed expiry from daily to weekly (an already-expired entry staying visible/spendable in a customer's balance for up to 6 extra days). Corrected: `cron-loyalty-expiry` stays daily (`ExpirePointsTriggerHandler` only), `cron-loyalty-expiry-warning` is the new weekly trigger (`NotifyExpiringPointsTriggerHandler` only). See S21 for the corrected Scheduler cadences.
4. **Cron controllers become publishers:** `CronBookingController.reminders()` → `triggerBus.publishTrigger('cron-reminders')`, returns `{ ok: true }` once published (not once the jobs complete). `CronLoyaltyController.runExpiry()` → `triggerBus.publishTrigger('cron-loyalty-expiry')`; `CronLoyaltyController.runExpiryWarning()` → `triggerBus.publishTrigger('cron-loyalty-expiry-warning')` — two different triggers, matching the two different Scheduler cadences. No `PubSubPushGuard` on these controllers — they stay behind the existing global `InternalApiGuard`, used only as the local/manual trigger path. Delete `cron-booking.controller.spec.ts`’s job-ordering test (`runs booking job before admin job`) — no ordering guarantee once the two jobs are independently-triggered handlers.
5. **Test doubles:** add trigger support to `apps/backend/src/test/infrastructure/in-memory-event-bus.ts` (no-op recorder) and `routing-in-memory-event-bus.ts` (real dispatch-to-handler routing, for integration specs). Add a row to `docs/ENGINEERING_RULES_BACKEND.md`’s “Test wiring for event handlers” table for the trigger-handler pattern (same table S02 added its push-endpoint row to).
6. **Idempotency — deliberately dropped, not deferred quietly (2026-07-10 discovery):** an earlier draft of this story added a `cron_run_log` table (booking + loyalty, `hasRun`/`markRun`) as a coarse per-tenant/day dedup gate. On review it turned out to be a false guarantee: `markRun()` can never be atomic with the `eventBus.publish()` calls it's meant to gate (a Postgres transaction can't span a Pub/Sub publish — the classic dual-write problem), so the table only protected against a narrow crash-window race while doing nothing for the more likely case of two overlapping/concurrent deliveries both passing the `hasRun()` check before either writes `markRun()`. It also duplicated ~26 lines of near-identical repository code per context, which is what tripped SonarCloud's new-code duplication gate. Removed entirely — `BookingReminderJob`, `AdminScheduleReminderJob`, and `NotifyExpiringPointsJob` revert to their pre-M17 shape (no dedup gate), same as before this story. The real fix is a **transactional outbox + inbox pattern** (a `shared` schema, atomic by construction, covering all `eventBus.publish()` call sites, not just cron) — tracked as its own initiative in `docs/DOMAIN_EVENTS.md`, not bolted onto this story. **Closed (TD24-S03, landed):** all 3 jobs now construct a `Command` with a deterministic `dedupKey` and publish through `OUTBOX_PUBLISHER` inside a per-tenant-batch `txManager.run()` — a retried/overlapping delivery collapses to one outbox row via Postgres `UNIQUE(dedup_key)`, the atomic guarantee `cron_run_log` could never provide. See `docs/DOMAIN_EVENTS.md` §Design and S03's own integration tests for the mechanism.
7. Remove/deprecate `CRON_SECRET` on the BFF: it protects nothing anymore (cron never transits the BFF; confirmed zero enforcement usage in BFF source beyond `env.validation.ts`). Delete from `apps/bff/src/config/env.validation.ts` + `.env.example` + docs reference.
8. Local dev: document (README section) how to trigger cron locally — `curl -X POST localhost:3001/cron/reminders` publishes the trigger; the pull-mode consumer (already open per S02 local default) picks it up asynchronously. Note this now depends on the local Pub/Sub emulator being up, and the curl response no longer waits for job completion.
9. **Doc sweep (§7 DoD — this story changes the flow these docs describe):** `docs/DOMAIN_EVENTS.md:381-382,396`, `docs/API_CONTRACTS.md:939-969`, `docs/DOMAIN_MODEL.md:53,58,440`, `docs/DOMAIN_EVENTS.md`, `docs/USE_CASES.md:658-662` all describe the old “Cloud Scheduler fires an authenticated HTTP POST directly at `/cron/*`” model — update to the Pub/Sub-trigger-channel model. `docs/INFRASTRUCTURE_SETUP.md` has the same stale content but is already banner-flagged under M17-S08 with its full rewrite deferred to S42 — no action there.

**Acceptance criteria:**
- [ ] `publishTrigger`/`registerTrigger` round-trip proven in both pull mode (local) and push mode (`/pubsub/push` routes by subscription name to the trigger handler, not the `DomainEvent` path)
- [ ] All four trigger handlers exist, each calling exactly one job
- [ ] `ExpirePointsJob`/`NotifyExpiringPointsJob` exist in `loyalty/application/jobs/`, matching booking’s file layout and `run(now, …)` signature; no remaining reference to the old `*UseCase` names (`grep -r ExpirePointsUseCase NotifyExpiringPointsUseCase`)
- [ ] `CronBookingController`/`CronLoyaltyController` publish triggers and no longer call jobs directly; still `InternalApiGuard`-protected, no `PubSubPushGuard`
- [ ] A failure in one handler (e.g. `BookingReminderTriggerHandler`) does not prevent the other’s subscription from being delivered/retried (spec proves isolation)
- [ ] `CRON_SECRET` removed from BFF env schema — no dangling references (`grep -r CRON_SECRET`)
- [ ] No `@google-cloud/*` import outside adapter/guard infrastructure files (trigger channel lives in the same adapter as the event channel)
- [ ] `InMemoryEventBus`/`RoutingInMemoryEventBus` support triggers; `docs/ENGINEERING_RULES_BACKEND.md` test-wiring table has a row for the pattern
- [ ] Doc sweep (item 9) complete — no live `docs/*.md` still describes direct Scheduler→HTTP cron delivery outside the already-banner-flagged S08 set

**Dependencies:** M17-S02

---

### M17-S04 — Real readiness checks (`/health/ready`) on all 3 services ✅ Done

**Agent:** `backend-ts` + `bff-ts` + `frontend-ts`
**Complexity:** S
**Docs to load:** `docs/OBSERVABILITY_STRATEGY.md` § Dashboards, alerts and uptime checks

**Description:**
`HealthController` exists in backend and BFF but `/health/ready` is a stub (always `{status:'ok'}`). Cloud Run readiness/startup probes depend on it being real. (Absorbs old M14-S07.)

**Readiness chains all the way down, not just to the next hop's liveness (corrected 2026-07-10 during implementation review):** an earlier draft of this story had each service's `/health/ready` check only the *liveness* of the service one hop below (BFF → backend's `/health/live`; web → BFF's `/health/live`), reasoning that chaining `/ready` through `/ready` would cascade a single DB blip into pulling all three services out of rotation at once. That reasoning borrows from Kubernetes' continuous readiness-gated traffic pulling, which **Cloud Run does not have** — S18 confirms Cloud Run exposes only a startup probe (gates a *new* instance before it joins rotation) and a liveness probe (restarts the container on failure); a running instance that loses a downstream dependency is never pulled from rotation (Cloud Run can't do that — S35's uptime/alert stack is the mitigation). Since `/health/ready` is only ever consumed by (a) the startup gate and (b) external uptime-check alerting — never by continuous traffic-pulling — there is no cascading-blast-radius cost to chaining it all the way down, and doing so is strictly more useful: it makes each hop's readiness answer "can the whole chain beneath me serve a real request," which is exactly what a startup gate and an uptime alert need. `/health/live` stays untouched by this — dependency-free at every service, since it's the only signal that should ever trigger a Cloud Run restart.

**What to implement:**
- **backend `GET /health/ready`:** `@nestjs/terminus` — TypeORM ping (`SELECT 1`, 2s timeout). Return `503` with per-check detail when failing (sanitize the failure body — don't leak the raw indicator error message on this `@Public()` route; log full diagnostics server-side). Do NOT check Pub/Sub here (publisher is lazy; a Pub/Sub blip must not take the API out of rotation) — log-only.
- **BFF `GET /health/ready`:** HTTP check → `GET ${BACKEND_INTERNAL_URL}/health/ready` (2s timeout, chained — see above).
- **web:** Next.js route handlers `app/api/health/live/route.ts` (static 200) and `app/api/health/ready/route.ts` (checks `GET ${bff}/health/ready` server-side via the canonical server fetch helper — no auth needed for health). Keep route files thin per repo rules; extract any logic to `shared/lib/` with unit tests.
- All health routes: excluded from rate limiting (verify throttler skip), excluded from `InternalApiGuard`, and later excluded from tracing (S33 notes this).
- `/health/live` stays dependency-free on all services (process-up = 200) — never chained, never gated on anything downstream.

**Acceptance criteria:**
- [ ] Backend `/health/ready` → `503` when Postgres is stopped (`pnpm infra:down`), `200` when healthy; `/health/live` → `200` even with DB down
- [ ] BFF `/health/ready` → `503` when backend is down
- [ ] Web `/health/ready` → `503` when BFF is down
- [ ] All checks have explicit timeouts (no hanging probes)
- [ ] Unit/integration specs per service in the same commit

**Dependencies:** none (parallelizable)

---

### M17-S05 — AppLogger ↔ Cloud Logging alignment (vendor-neutral core) ✅ Done

**Agent:** `backend-ts`
**Complexity:** S
**Docs to load:** `docs/OBSERVABILITY_STRATEGY.md` § Logs

**Description:**
`packages/observability` `AppLogger` already emits structured JSON with `tenantId` + `correlationId` (AsyncLocalStorage). Align the output so Cloud Logging parses it natively, without making the logger GCP-dependent. (Absorbs old M14-S08; the “audit all call sites” part shrinks to a verification pass.)

**What to implement:**
1. Emit a top-level `severity` field (`DEBUG|INFO|WARNING|ERROR`) — Cloud Logging’s level field; keep the existing `level` field too (vendor-neutral consumers use it).
2. `message` as top-level string; ERROR logs include `metadata.stack`.
3. Trace correlation: when an active OTel span exists (after S33), add `logging.googleapis.com/trace: projects/${GCP_PROJECT}/traces/${traceId}` + `logging.googleapis.com/spanId`. Implement behind a tiny formatter hook so the GCP-specific field names live in ONE clearly-commented function (`// GCP-specific field names — swap here on vendor change`). `GCP_PROJECT` optional env; fields omitted when unset (local dev).
4. `LOG_LEVEL` env respected (`INFO` default, `DEBUG` dev).
5. Verification pass: `pnpm lint` zero `no-console`; spot-check that use cases/event handlers log start/completion with `tenantId` + `correlationId` (fix stragglers found — do not boil the ocean).

**Acceptance criteria:**
- [x] A log line in dev shows: `severity`, `level`, `message`, `service`, `tenantId`, `correlationId`, ISO timestamp
- [x] Trace fields appear only when a span is active AND `GCP_PROJECT` is set
- [x] GCP field names isolated to one function with the portability comment
- [x] `packages/observability` specs updated in the same commit

**Dependencies:** none (S33 later activates the trace fields)

---

### M17-S06 — Production environment guards ✅ Done

**Agent:** `backend-ts` + `bff-ts`
**Complexity:** S
**Docs to load:** M115 IA file (Dev Login), `docs/CODE_STANDARDS.md`

**Description:**
Codify “this must never run in production” rules as startup errors, so a copy-pasted env file can’t create a hole.

**`APP_ENV`** (fixes a real contradiction found in the 2026-07-07 full-plan review — **enum now introduced in M17-S02, not here**, discovery 2026-07-09): both cloud environments run `NODE_ENV=production` (that is how the Docker images are built — running Nest/Next otherwise is wrong), so `NODE_ENV` **cannot** distinguish staging from prod. `APP_ENV=local|staging|production` (validated enum, default `local`) was added to the **backend** schema in **M17-S02** (it needed the enum to gate `PubSubPushGuard` enforcement without relying on the `NODE_ENV` coincidence). This story adds the same enum to the **BFF** schema; `S18` sets it per environment for both apps. Environment-specific runtime policy keys on `APP_ENV`; `NODE_ENV` remains build/runtime mode only. Without this split, S27's `ENABLE_DEV_AUTH=true` in staging would trip rule 1 and the staging BFF would refuse to boot.

**Rules to enforce in `env.validation.ts` (Zod `superRefine`) of the respective app:**
1. **BFF:** `APP_ENV=production` + `ENABLE_DEV_AUTH=true` → startup error (staging explicitly allowed — E2E depends on it; verify whether M115-S02 added a `NODE_ENV`-based guard and migrate it to `APP_ENV`).
2. **backend:** `APP_ENV != local` + `PUBSUB_CONSUMER_MODE` ≠ `push` → startup error (staging/prod run push; pull outside local would silently drop events at scale-to-zero).
3. **backend:** `APP_ENV != local` + `EMAIL_ADAPTER=mailhog` → startup error (MailHog is local-only; no override var).
4. **both:** `JWT_SECRET` length ≥ 64 in production. Note (2026-07-08): the backend **base** schema currently enforces min 32 (`apps/backend/src/config/env.validation.ts`) while the BFF enforces 64 — tighten the backend base schema to 64 in this story (one shared secret, one rule; update `.env.example`), not just a prod `superRefine`.

(Rules dropped, discovery 2026-07-09: (a) `PUBSUB_PUSH_GUARD_ENFORCE` no longer exists — S02 derives guard enforcement directly from `APP_ENV !== 'local'` inside `PubSubPushGuard`, with no separate settable var, so there's nothing left to misconfigure here; (b) a separate `PUBSUB_AUTO_CREATE=true` rule keyed to `NODE_ENV` is unnecessary here — S02's `superRefine` already enforces the broader `APP_ENV !== 'local'` + `PUBSUB_AUTO_CREATE=true` → error, which covers both cloud envs regardless of consumer mode; re-adding a `NODE_ENV`-keyed version would be a pure duplicate.)

**Also in this story — `DB_POOL_SIZE` (backend):** add `DB_POOL_SIZE` to the backend env schema (optional int, default 10 for local dev) and wire it into the TypeORM datasource options (`poolSize`/`extra.max` — verify the exact option the pg driver honors in this TypeORM version). This is the serverless connection-math lever: every Cloud Run instance opens its own pool, so cloud envs set a small value (S18 sets `DB_POOL_SIZE=3`) to keep `max_instances × pool` under the DB tier's `max_connections`. See M17-S46 for the managed-pooling upgrade path.

**Acceptance criteria:**
- [ ] Each rule has a spec (valid prod env passes; each violation produces a descriptive startup error naming the offending var)
- [ ] `DB_POOL_SIZE` validated, defaulted, and demonstrably applied to the pg pool (spec or runtime assertion)
- [ ] `.env.example` files updated with the new vars and safe defaults
- [ ] No behavior change in dev/test modes

**Dependencies:** M17-S02 (`APP_ENV` enum + `PUBSUB_CONSUMER_MODE` var name exists), M17-S03 (cron var names exist)

---

### M17-S30 — Rate limiting finalization ✅ Done

> Moved from Wave 5 (2026-07-07 second review): pure app code with no cloud dependency — landing it before staging is publicly reachable closes the unthrottled window.

**Agent:** `bff-ts`
**Complexity:** S
**Docs to load:** `docs/BFF_ARCHITECTURE.md` § rate limiting

**Discovery finding (2026-07-18, pre-implementation review):** `ThrottlerModule.forRoot()` is registered in `app.module.ts` with `public`/`authenticated` named tiers, and `bookings.controller.ts`'s `/attachments/signed-url` route already carries a `@Throttle({ default: { limit: 10, ttl: 60_000 } })` decorator — but `ThrottlerGuard` is never bound anywhere (not in `APP_GUARD`, not per-route via `@UseGuards`). Registering the module alone does not enforce anything; **zero rate limiting is active in the app today**, including on the signed-URL endpoint despite its decorator. This story is what makes any of it real.

**Description (simplified 2026-07-18 — see rationale below):**
Bind `ThrottlerGuard` globally (`APP_GUARD`) and finalize:
- **One default per-IP tier: 60/min.** The JWT-`sub`-keyed `authenticated` (300/min) tier from the original spec is **dropped** — identity-keyed limiting adds real implementation complexity (a custom tracker reading `req.user`) for a threat this project doesn't face at MVP scale (a handful of staff/customers per tenant). If per-`sub`/per-tenant limiting is ever needed, that's a new story, not this one.
- **Environment-gated entirely (discovery finding, added 2026-07-19 — S30's own PR broke CI twice before this was added):** override `shouldSkip()` to no-op the whole guard unless `APP_ENV` is `staging` or `production`. Rate limiting only ever protects a real deployed environment; `local` (the default when `APP_ENV` is unset, which covers both a developer's machine and CI — nothing sets `APP_ENV` in the Playwright/E2E jobs) was never a target. Without this, the blanket default tier applies to every BFF call from every parallel E2E worker sharing one CI runner IP — genuinely exceeded by ordinary test traffic across unrelated routes, not abuse.
- Tightened per-endpoint overrides: `/auth/*` token issuance **10/min per IP**; `/attachments/signed-url` **10/min** (decorator already present, now actually enforced). `/auth/dev-login` is exempted from the `/auth/*` tier via `@SkipThrottle()` — it's already hard-gated by `ENABLE_DEV_AUTH=true` + blocked outright in production, so it's never reachable by real traffic; without this exemption, CI's own dev-login test-helper (called once per E2E test, all from one runner IP) exhausts the bucket and every subsequent test fails at setup.
- `/health/*` bypassed via `@SkipThrottle()`.
- `429` responses as RFC 9457 with pt-BR detail (`AuthErrorCode.RATE_LIMITED`); standard `X-RateLimit-*` headers.
- **Cloud Run caveat (document in code):** per-instance in-memory throttling is per-instance — with `max_instances` small this is acceptable at MVP; a shared store (Memorystore) is the documented scale-up path, not built now (FinOps).
- **Signed-URL endpoints outside `/attachments/*` don't need their own tier:** `POST /tenants/hotsite/images/signed-url` (+ `read-signed-url`) also mint GCS signed URLs but sit behind `@Roles('MANAGER')` — a full JWT + tenant-scoped role check is already a stronger gate than IP-based counting (abuse requires a real, accountable manager account), so the 60/min default is adequate there. Only `@Public()` routes that mint something costly need a tighter override.

**Scope trim — backend items dropped entirely (2026-07-18 discovery):** the original spec also listed backend's `POST /internal/tenants` **3/hour** and a `/pubsub|cron` bypass. Both are out of reach for this `bff-ts`-tagged story and out of scope for this story full stop: `POST /internal/tenants` is **never routed through the BFF at all** — it is reached only from the IAP relay VM's VPC-internal path, with the relay service account's IAM identity plus the two application secret headers. The backend has zero `@nestjs/throttler` infrastructure today. The endpoint already sits behind independent IAM, `INTERNAL_API_KEY`, and `PLATFORM_ADMIN_KEY` gates before a request reaches app code — an app-level rate limit on top is genuinely redundant, not a gap. Same reasoning for pubsub/cron: BFF has no such routes at all (backend-only, invoked by GCP infra, never public). If backend-side throttling is ever wanted, it's a new `backend-ts` story, not this one.

**Rationale for simplification (2026-07-18 discussion):** rate limiting was found to conflate three distinct problems — volumetric DDoS (Cloudflare's job, not app code), the serverless "denial of wallet" risk (bounded by `max_instances` + billing budget alerts, not the throttler), and targeted low-rate application abuse (brute force, signed-URL spam) — which is the *only* problem this story actually solves, because it's the only one invisible to an edge/WAF. General per-IP edge-level throttling belongs in **Cloud Armor rate-based rules** once the edge exists in prod (S22/S36) — defense-in-depth, not built here; tracked as a small scope addition to those stories, not this one. Staging has no edge at all (no Cloudflare/ALB, D5) and no near-term plan to add one purely for rate-limiting parity (would triple staging's cost for a problem that doesn't exist pre-launch) — so this BFF-level throttle remains staging's *only* limiter, which is why it must be real, not decorative.

**Client-IP extraction (added 2026-07-07 — per-IP tiers are useless or spoofable if this is wrong):** behind the prod chain (Cloudflare → ALB → Cloud Run) the socket peer is never the client. Resolve the throttle key in one env-selected helper (`APP_ENV`): **prod** keys on `CF-Connecting-IP` — trustworthy *only* because S36 origin lockdown guarantees traffic entered via Cloudflare (state the coupling in a code comment); **staging** (no Cloudflare/ALB) keys on the rightmost `X-Forwarded-For` hop, appended by Cloud Run's front end; the leftmost XFF value is attacker-controlled and must never be trusted. Unit-test all branches.

**Superseded (`TD38`, staging, 2026-07-31):** the CF-Connecting-IP/rightmost-XFF derivation above described in this story was verified live in M17-S27 (PR #281) and found broken — every real caller reaches BFF through `ikaro-web`'s same-origin gateway, which opens a *new* connection from `ikaro-web` itself, so neither raw proxy header ever carried the real browser IP. `apps/bff/src/shared/http/client-ip.ts` no longer derives anything from `X-Forwarded-For`/`CF-Connecting-IP` in staging — it trusts a new `X-Real-Client-Ip` header that `ikaro-web` resolves (using this same derivation logic, now relocated to `packages/http-utils`) on the genuinely trustworthy browser→web hop and forwards, now that BFF's staging ingress only accepts calls from `ikaro-web`. See `plan/M17-CLOUD-DEPLOY.md`. Prod is unchanged (Story B pending) — still uses `CF-Connecting-IP` as described above.

**Acceptance criteria:**
- [ ] `ThrottlerGuard` bound globally; confirm via a spec that an unthrottled route 61st request in a minute → 429 (proves the guard is actually active, not just configured)
- [ ] `shouldSkip()` specs: does not skip in `staging`/`production`; skips when `APP_ENV` is unset or any other value (covers CI/local)
- [ ] 61st anonymous request in a minute → 429 Problem Detail (pt-BR) — when `APP_ENV` is `staging`/`production`
- [ ] `/auth/*` and `/attachments/signed-url` enforce their tighter tiers (specs); `/auth/dev-login` specifically stays exempt (spec asserting the `@SkipThrottle()` metadata is present, not just that the decorator line exists in source)
- [ ] Health path never throttled (specs)
- [ ] Headers decrement correctly; specs for each tier
- [ ] IP-extraction helper specs: prod `CF-Connecting-IP`, staging rightmost-XFF, spoofed leftmost-XFF ignored

**Dependencies:** none (prod's trust in `CF-Connecting-IP` becomes real when S36 enables origin lockdown — a config/runtime concern, not a code dependency)

---

### M17-S32 — Signed OAuth `state` (CSRF) wrapping the existing payload ✅ Done

> Moved from Wave 5 (2026-07-07 second review): pure app code with no cloud dependency — closes a known CSRF hole before staging exposes the OAuth flow publicly.

**Agent:** `bff-ts`
**Complexity:** S
**Docs to load:** `docs/BFF_ARCHITECTURE.md` § security, `apps/bff/src/features/auth/oauth-state.ts`, `google.strategy.ts`

**Description:**
Old M16-S11 redesigned: `state` today carries functional routing data (`''`, `<slug>`, `__staff__`, `__staff__:<slug>`) with **no integrity/anti-CSRF protection**. Naively replacing it with a nonce breaks staff/tenant login routing. Instead: `state` becomes a short-lived signed JWT `{ loginType?, tenantSlug?, nonce: uuidv7() }` (5-min TTL) via the existing `JwtIssuerService`.

**What to implement:**
- `encodeOAuthState()` → returns the signed JWT; `decodeOAuthState()` → verifies signature + TTL, returns payload; invalid/expired/missing → `400` Problem Detail on the callback (never a silent fallback to customer flow — fail closed).
- Keep slug validation (`SLUG_REGEX`) inside the payload creation.
- Update `google.strategy.ts` + all `encodeOAuthState` call sites + specs (tampered token, expired token, missing state, valid staff and customer flows).

**Acceptance criteria:**
- [ ] Redirect to Google carries a JWT `state`; callback verifies it
- [ ] Tampered/expired/missing state → 400 (three specs)
- [ ] Staff login with `?tenantSlug=` still routes correctly end-to-end (existing E2E `hotsite-auth-bar.spec.ts` stays green)

**Dependencies:** none

---

### M17-S47 — BFF attaches Google ID tokens to backend calls (Cloud Run IAM auth) ✅ Done

**Agent:** `bff-ts`
**Complexity:** M
**Docs to load:** `docs/BFF_ARCHITECTURE.md`, M115 IA § S03 (InternalApiGuard)

**Description:**
**Found in review (2026-07-07):** S18 sets the backend to `--no-allow-unauthenticated` (Cloud Run IAM layer), but the BFF currently authenticates only at the app layer (`X-Internal-Key`). Without a Google-signed ID token, every BFF→backend call would be rejected by Cloud Run **before** `InternalApiGuard` runs — staging would break at S27. This story adds the missing IAM leg while keeping `X-Internal-Key` as the second, app-layer defense.

**What to implement:**
1. `BACKEND_AUTH_MODE=none|iam` in BFF `env.validation.ts` (`none` default for local dev; startup guard: `NODE_ENV=production` requires `iam`).
2. In `iam` mode, the BFF's backend HTTP client attaches `Authorization: Bearer <ID token>` to **every** backend request — including the `/health/ready` dependency ping (S04). Use `google-auth-library`'s `getIdTokenClient(audience)` where `audience` = the backend's run.app URL (env `BACKEND_AUDIENCE`, defaulting to `BACKEND_INTERNAL_URL`); the library fetches tokens from the Cloud Run metadata server and caches/refreshes them automatically — no keys involved (the BFF's runtime SA identity is used; S17 already grants it `run.invoker` on the backend).
3. Wrap the token client behind a small port (`IIdentityTokenProvider`) so unit tests use an InMemory double and no `google-auth-library` import leaks outside the adapter (anti-lock-in guardrail 1).
4. Note the header layering: Cloud Run consumes `Authorization`; `X-Internal-Key` and actor headers (`X-Actor-*`) are untouched and continue to serve the app layer.
5. **Implementation mechanism (clarified in discovery, 2026-07-18):** attach the ID token via a single axios request interceptor registered once against the shared `HttpService`, not by patching each call site individually — this covers all three distinct patterns that currently reach the backend: `BackendHttpService`'s `headers()`-based methods (get/post/patch/delete), its `*ForPublic` methods (get/post/patchForPublic — currently build headers inline, bypassing `headers()`), and `HealthController`'s readiness ping (a separate `HttpService` injection in `app.module.ts`, not through `BackendHttpService` at all). Missing any of the three would silently leave that path unauthenticated once the backend goes `--no-allow-unauthenticated`.

**Acceptance criteria:**
- [ ] `iam` mode: all backend calls (including readiness ping) carry a fresh ID token with the backend audience; expired tokens are transparently refreshed (spec via stubbed provider)
- [ ] `none` mode: behavior identical to today (local dev unaffected; all existing BFF specs green)
- [ ] `NODE_ENV=production` + `BACKEND_AUTH_MODE=none` → startup error (spec)
- [ ] No `google-auth-library` import outside the token-provider adapter
- [ ] `.env.example` updated

**Dependencies:** M17-S04 (readiness ping exists). **Blocker for M17-S18 and M17-S27** — without this, IAM-authenticated backend rejects all BFF traffic.

---

### M17-S52 — `PlatformAdminGuard` header migration (`X-Platform-Admin-Key`) ✅ Done

**Agent:** `backend-ts`
**Complexity:** S
**Docs to load:** M02 IA § PlatformAdminGuard, `docs/CODE_STANDARDS.md`

**Description:**
**Found in review (2026-07-08):** `PlatformAdminGuard` reads the platform admin key from the `Authorization` header (`apps/backend/src/shared/guards/platform-admin.guard.ts`). In cloud, tenant provisioning goes through `gcloud run services proxy` (§2), which injects its own `Authorization: Bearer <IAM ID token>` into every forwarded request — the two uses of the header collide, and the S37 go-live runbook would fail at the first-tenant step. Move the key to a dedicated header **before** any cloud story depends on it.

**What to implement:**
1. `PlatformAdminGuard` reads `X-Platform-Admin-Key` (timing-safe comparison unchanged). No fallback to `Authorization` — one header, fail closed.
2. Update the guard specs, the internal-tenant controller unit + integration specs, and every doc/runbook snippet showing the provisioning curl (grep `PLATFORM_ADMIN_KEY` across `docs/` and this file).
3. Grep for any tooling sending the key via `Authorization` and migrate call sites.

**Acceptance criteria:**
- [ ] Guard accepts the key only via `X-Platform-Admin-Key`; an `Authorization`-borne key → 401 (spec)
- [ ] Timing-safe comparison preserved (spec)
- [ ] All docs/runbook snippets show the new header; `grep -rn "Authorization.*PLATFORM_ADMIN"` finds nothing
- [ ] Rate-limit behavior on the provisioning route (S30) unaffected

**Dependencies:** none (must land before M17-S27 exercises provisioning)

---

## Wave 1 — Accounts & Day-0 bootstrap (manual runbooks; cloud charges begin)

> Wave 1 stories are **runbooks**: manual steps executed once and documented. Output goes to `docs/BOOTSTRAP_LOG.md` (**gitignored** — contains real IDs/emails). Each story’s PR contains only the runbook/docs + `.gitignore` updates, never credentials.

---

### M17-S07 — Google Cloud account, organization, billing & budget alerts ✅ Done

**Agent:** `devops`
**Complexity:** M
**Docs to load:** none (greenfield)

**Description:**
Create the Google Cloud footprint from zero, with security posture set BEFORE any resource exists.

**Runbook steps:**
1. **Cloud Identity Free + Organization (recommended, do first):** sign up for Cloud Identity Free using `ikaro.online` (requires a TXT DNS verification — doable at the current registrar before Cloudflare migration). This creates a GCP **Organization**, which unlocks org policies (step 5) and clean IAM. Create an admin identity (e.g. `admin@ikaro.online`) — do not run the platform from a personal gmail.
2. **Enforce 2FA** on the admin account (authenticator app minimum; hardware key recommended). Document recovery codes storage (offline).
3. **Break-glass admin (moved from S50, 2026-07-07):** create a second admin identity now (e.g. `breakglass@ikaro.online`) — the lockout risk it covers is live from this story onward, not from Wave 5. Hardware security key, stored offline and physically separate from daily hardware; never used day-to-day; any use is written up. S50 writes the policy and runs the login+revoke drill.
4. **Billing account:** create, attach payment method.
5. **Budgets & alerts:** one budget for the billing account: alerts at **$25, $50 (target ceiling), $75** with email notifications; plus per-project budgets after S08.
6. **Org policies** (once org exists): `iam.disableServiceAccountKeyCreation` (enforce — pairs with D6), `iam.automaticIamGrantsForDefaultServiceAccounts` (disable), `compute.requireOsLogin` (defense in depth; no VMs planned at the time — TD32, 2026-07-24, later added the on-demand relay VM described at D1/D4, which enables OS Login at the instance level regardless, so this org policy and that design agree rather than conflict). Document any policy that must be exempted later, with rationale.
7. **Secure-by-default policies on new orgs (review finding, 2026-07-08):** newly created Organizations ship with `iam.allowedPolicyMemberDomains` (Domain Restricted Sharing) and `storage.publicAccessPrevention` **enforced by default**. Two later stories break under them with opaque errors: S14's public hotsite bucket (`allUsers: objectViewer`) and S18's `--allow-unauthenticated` on BFF/web (allow-unauthenticated = an `allUsers` grant on `run.invoker`). Keep both enforced at org level and add **project-level exceptions** on `ikaro-staging`/`ikaro-prod`; record the exception commands in `BOOTSTRAP_LOG.md`. S14/S18 reference this step.
8. Install `gcloud` CLI locally; `gcloud auth login` as the admin identity.

**Acceptance criteria:**
- [ ] Organization exists rooted on `ikaro.online`; admin account has 2FA enforced
- [ ] Break-glass admin identity exists; hardware key stored offline (policy + drill land in S50)
- [ ] Budget alerts at $25/$50/$75 verified (send test notification)
- [ ] `iam.disableServiceAccountKeyCreation` enforced at org level
- [ ] Domain-restricted-sharing + public-access-prevention posture set per step 7; project-level exceptions documented (S14/S18 depend on them)
- [ ] `docs/BOOTSTRAP_LOG.md` created, gitignored, records every step with dates
- [ ] No resource created outside this runbook’s scope

**Dependencies:** none

---

### M17-S08 — GCP projects, APIs, Terraform state bucket & Workload Identity Federation ✅ Done

**Agent:** `devops`
**Complexity:** M
**Docs to load:** `docs/INFRASTRUCTURE_SETUP.md` (reference only — M17 §0 wins on conflicts)

**Description:**
The chicken-and-egg bootstrap: the minimal manual resources Terraform itself needs. Everything else is Terraform (Wave 2).

**Runbook steps:**
1. Create projects `ikaro-staging` and `ikaro-prod` under the org; link billing; add per-project budgets ($15 staging / $40 prod).
2. Enable APIs on both: `run.googleapis.com`, `sqladmin.googleapis.com`, `pubsub.googleapis.com`, `secretmanager.googleapis.com`, `artifactregistry.googleapis.com`, `cloudscheduler.googleapis.com`, `compute.googleapis.com` (LB, prod), `servicenetworking.googleapis.com` (private SQL), `iamcredentials.googleapis.com` (WIF), `monitoring.googleapis.com`, `cloudtrace.googleapis.com`, `logging.googleapis.com`, **`iam.googleapis.com` and `cloudresourcemanager.googleapis.com`** (missing from this list originally — found via M17-S24's first real `terraform plan` run, 2026-07-21: reading a service account's or a project's own IAM policy needs both, distinct from `iamcredentials.googleapis.com`'s narrower WIF-token-exchange purpose; neither was auto-enabled by project creation either). Terraform enables `iap.googleapis.com` unconditionally in each environment root, before the TD32 relay module can create its instance-scoped IAP binding; it is intentionally not an operator-run bootstrap command.
3. **State bucket:** `gs://ikaro-tfstate` in `ikaro-prod`, region `southamerica-east1`, **versioning ON**, uniform bucket-level access, public access prevention enforced. State prefixes: `envs/staging`, `envs/prod` (one state per env — never shared).
4. **CI service accounts — three per project, split by blast radius** (review finding, 2026-07-07). **No keys on any** (org policy blocks them):
   - `ikaro-tf-deployer@<project>` — Terraform applies only. Broad infra roles: `roles/run.admin`, `roles/cloudsql.admin`, `roles/pubsub.admin`, `roles/secretmanager.admin`, `roles/compute.networkAdmin`, `roles/iam.serviceAccountAdmin`, `roles/iam.serviceAccountUser`, `roles/storage.admin`, `roles/cloudscheduler.admin`, `roles/monitoring.editor`, `roles/serviceusage.serviceUsageAdmin` (enables Terraform-managed project APIs, including IAP) (prod one additionally `roles/artifactregistry.admin` on the shared registry). `roles/storage.objectAdmin` on the state bucket, **scoped by IAM condition to its own env prefix** (`resource.name.startsWith("projects/_/buckets/ikaro-tfstate/objects/envs/<env>")`) — the staging deployer is mintable from any merge to `main` with no approval, so unscoped access would let it tamper with prod state ahead of the next prod apply. **Corrected/completed by M17-S24 (2026-07-21, found via the first real push-to-main apply — staging's `apply-staging` had never actually run under this identity before):** two grants were still missing. (1) The env-prefix-conditioned `objectAdmin` binding above can gate object-level `get`/`create`/`delete` but never `storage.objects.list` (GCS evaluates `list` against the bucket resource, which has no per-env object suffix to match); fixed with an unconditioned `roles/storage.legacyBucketReader` grant (bucket-wide `list` + metadata `get` only — deliberately excludes `storage.objects.get`, so staging's deployer still cannot read prod's actual state content). (2) Applying any of `modules/iam`'s (since deleted, M19-S02; now `foundation/modules/runtime-identities/`) `google_project_iam_member` resources needs `resourcemanager.projects.getIamPolicy`/`setIamPolicy`, which none of the broad roles above include (they cover IAM policy for their own resource type only); fixed with `roles/resourcemanager.projectIamAdmin` (project-level IAM policy read/write, nothing else). Both fixes applied to both envs' tf-deployer proactively; only staging's apply has actually verified them live (clean "0 added, 0 changed, 0 destroyed") — prod's `apply-prod` has never run (see S37).
   - `ikaro-app-deployer@<project>` — app deploy pipelines only. Narrow: `roles/run.developer` (deploy/update services + execute jobs), `roles/artifactregistry.writer` on the shared registry, `roles/iam.serviceAccountUser` **only on the runtime SAs** (not project-wide).
   - `ikaro-tf-planner@<project>` — PR `terraform plan` only. Read-only: `roles/viewer` + `roles/storage.objectViewer` on the state bucket (+ `roles/secretmanager.viewer` for metadata). Cannot mutate anything — safe to expose to PR-triggered workflows. **Corrected/completed by M17-S24 (2026-07-21, found via the first real pipeline `terraform plan` run):** two grants were still missing and both fixes preserve the read-only guarantee — (1) `roles/viewer` deliberately excludes `*.getIamPolicy` permissions (a GCP design choice), so tf-planner couldn't read the IAM policy of any `google_*_iam_member`-bound resource (storage buckets, Pub/Sub topics, service accounts — `modules/iam`, since replaced by `foundation/modules/runtime-identities/` + `workload-iam/`, created many); fixed initially with `roles/iam.securityReviewer` (purpose-built, `*.getIamPolicy`-only, no writes) at the project level, then **narrowed further the same day** to a custom project-level role, `tfPlannerIamPolicyReader` (created separately per project — no org-level role-creation permission available), containing exactly the 8 `getIamPolicy` permissions this codebase's `google_*_iam_member` resources actually need (grepped live: artifact registry, Cloud Run v2, project, Pub/Sub topic/subscription, Secret Manager, service account, storage bucket). Verified by removing `securityReviewer` first and re-testing a real plan with only the narrow role — identical result to before, confirming no gap. (2) Even a read-only `terraform plan` acquires a GCS state lock, which needs `storage.objects.create`/`delete` on the `.tflock` object — `storage.objectViewer` alone doesn't cover it; fixed with a `roles/storage.objectAdmin` binding condition-scoped to exactly `envs/<env>/default.tflock` (same pattern as tf-deployer's existing prefix-scoped binding, just narrowed to one object instead of one prefix).
5. **WIF:** in each project — pool `github-pool`, OIDC provider `github` (`https://token.actions.githubusercontent.com`), attribute mapping `attribute.repository=assertion.repository`, `attribute.ref=assertion.ref`, and a composite `attribute.repo_ref=assertion.repository + "@" + assertion.ref`; provider-level condition `assertion.repository == "lmmoreira/ikaro"`. Bindings (review finding — repo-only is too broad):
   - `tf-deployer` + `app-deployer`: `roles/iam.workloadIdentityUser` bound to `principalSet://…/attribute.repo_ref/lmmoreira/ikaro@refs/heads/main` — **deploy credentials mintable from `main` only**; a tampered PR workflow cannot impersonate them.
   - `tf-planner`: bound to `attribute.repository/lmmoreira/ikaro` (any ref — plans must run on PRs).
   - **Prod tightening (required, 2026-07-07; mechanism corrected 2026-07-08):** prod-project `tf-deployer`/`app-deployer` may only mint inside jobs running in the approved `production`/`production-infrastructure` environments on `main`. ⚠️ Separate principalSet bindings **OR** together — binding `attribute.repo_ref` and a standalone `attribute.environment` side by side would let *either* claim alone impersonate. The AND requires ONE composite mapped attribute, e.g. `attribute.repo_ref_env = assertion.repository + "@" + assertion.ref + "@" + <environment-or-"-">` (guard the missing claim — PR-planner tokens carry no `environment`; verify the exact CEL guard form, e.g. `has()`/ternary, at implementation time), with prod deployers bound to the single principalSet `…/attribute.repo_ref_env/lmmoreira/ikaro@refs/heads/main@production` (infra deployer: `…@production-infrastructure`). `workflow_ref` pinning stays documented-optional (brittle: a workflow file rename silently bricks deploys; the environment claim gives the same guarantee robustly).
6. Smoke-test WIF from a throwaway GitHub Actions run (`google-github-actions/auth@v2` + `gcloud auth print-access-token`): planner works from a PR ref; deployer impersonation **fails** from a non-`main` ref and succeeds from `main`; prod deployer impersonation **fails** from a `main` run outside the approved environment and succeeds inside it.

**Security notes:** `tf-deployer` remains broad by necessity but is exercised rarely and only from `main`; the frequently-run app pipeline holds the narrow credential. Runtime SAs (S17) are least-privilege. Revisit further scope-tightening post-launch (tracked in S42).

**Acceptance criteria:**
- [ ] Both projects exist with APIs enabled and budgets attached
- [ ] `gsutil ls gs://ikaro-tfstate` OK; versioning + public-access-prevention verified
- [ ] All six SAs (3 × 2 projects) exist with the role split above; app-deployer demonstrably cannot run `terraform apply` (missing infra roles) and planner cannot mutate
- [ ] State-prefix condition proven: staging `tf-deployer` writes `envs/staging/*` but is denied on `envs/prod/*` (and vice versa)
- [ ] WIF: planner auth OK from a PR ref; deployer auth REJECTED from a PR ref, OK from `main`; prod deployers REJECTED from `main` outside the approved environments; any other repo rejected entirely
- [ ] Zero SA keys exist (`gcloud iam service-accounts keys list` on each SA shows only Google-managed)
- [ ] Provider resource names + all SA emails recorded in `BOOTSTRAP_LOG.md`

**Dependencies:** M17-S07

---

### M17-S09 — Cloudflare account + `ikaro.online` zone migration ✅ Done

**Agent:** `devops`
**Complexity:** S
**Docs to load:** none

**Description:**
Create the Cloudflare footprint and move `ikaro.online` DNS to it. No production traffic exists yet, so this is zero-risk to do early.

**Runbook steps:**
1. Create Cloudflare account (free plan) with **2FA enforced**; use the admin email from S07.
2. Add zone `ikaro.online`; import existing DNS records; switch nameservers at the current registrar to Cloudflare’s. Wait for activation.
3. Zone settings: SSL/TLS mode **Full (strict)** (the ALB will present a Google-managed cert); Always Use HTTPS ON; minimum TLS 1.2.
4. Create a scoped **API token** (Zone:DNS:Edit + Zone:Cache Purge for `ikaro.online` only) — needed later by S22 (DNS records) and S41 (cache purge). Store in a password manager now; it enters GitHub/Secret Manager only in the story that consumes it.
5. Optional at this stage: consider Cloudflare Registrar for future renewals (at-cost pricing).

**Acceptance criteria:**
- [ ] Zone active on Cloudflare; `dig NS ikaro.online` shows Cloudflare nameservers
- [ ] SSL mode Full (strict); HTTPS redirect on
- [ ] 2FA on the Cloudflare account
- [ ] Scoped API token created (never a Global API Key) and stored outside the repo
- [ ] Steps recorded in `BOOTSTRAP_LOG.md`

**Dependencies:** M17-S07 (admin identity; TXT verification for Cloud Identity should be done before nameserver switch or re-added after)

---

### M17-S10 — Google OAuth consent + clients, email provider (Brevo) ✅ Done

**Agent:** `devops`
**Complexity:** S
**Docs to load:** `docs/INFRASTRUCTURE_SETUP.md` (reference only — M17 §0 wins; its former OAuth section was dropped in the lean rewrite)

**Description:**
The two external service prerequisites for a working deployment: Google OAuth (login) and a transactional email provider.

> **Provider switch (2026-07-15):** SendGrid was rejected by Twilio's own compliance/vetting review during account signup (generic denial, no reason disclosed), and had separately retired its free plan in 2025. Switched to **Brevo** instead (see `docs/BOOTSTRAP_LOG.md`'s M17-S10 entry for the full comparison and DNS record trail). The runbook and application configuration use Brevo; staging email delivery was verified end to end.

**Runbook steps:**
1. **OAuth consent screen** (in `ikaro-prod`, shared by both envs or one per project — one per project preferred for isolation): External type; app name, support email, domain `ikaro.online`. Stays in **Testing** mode until go-live: add every staging tester as a Test User (without this, staging login returns `Error 403: access_denied` — Google policy, not a bug).
2. **OAuth clients** (Web application), one per env:
   - staging: authorized redirect `https://<web-staging-run-url>/v1/auth/google/callback` (the web-origin `/v1` gateway forwards it to BFF). Register it after the web Cloud Run URL exists; redirect URIs are freely editable and changes take effect in minutes.
   - prod: `https://ikaro.online/v1/auth/google/callback`
   - Record client IDs; secrets go straight to a password manager → Secret Manager in S27/S37.
3. **Brevo** (switched from SendGrid — see note above): create account; verify sender domain `ikaro.online` (DKIM CNAME records + ownership TXT — added via Cloudflare's one-time scoped auto-connect, done after S09); publish a **DMARC** record too (`_dmarc.ikaro.online`, `v=DMARC1; p=none; rua=mailto:rua@dmarc.brevo.com,mailto:<admin>` to monitor — include your own address alongside Brevo's default so you retain visibility, tighten to `p=quarantine` once alignment is confirmed — deliverability + spoofing protection); create two **SMTP keys** (staging, prod) — not general API keys — since SMTP keys are structurally send-only, matching "Mail Send permission only" without needing granular API-key scoping. No IP restriction (Cloud Run has no static outbound IP; no Cloud NAT provisioned).
4. Plan for go-live: consent screen **verification/publishing** takes days–weeks with Google — start the submission during Wave 5, not at go-live day (tracked in S37 checklist).

**Acceptance criteria:**
- [ ] Two OAuth clients exist with correct redirect URIs; test users added
- [ ] Brevo domain authentication (DKIM) verified on `ikaro.online`; DMARC record published
- [ ] API keys scoped to Mail Send only; nothing committed to git
- [ ] `BOOTSTRAP_LOG.md` updated

**Dependencies:** M17-S09 (DNS for domain verification)

---

### M17-S48 — Supersession banners on legacy infra docs ✅ Done

**Agent:** `devops`
**Complexity:** S
**Docs to load:** none (this story is about the docs themselves)

**Description:**
**Found in review (2026-07-07):** Wave 2+ stories cite `docs/DEPLOYMENT_STRATEGY.md`, `docs/INFRASTRUCTURE_SETUP.md`, `docs/CI_CD_PIPELINE.md`, `docs/INFRASTRUCTURE_TOOLING_MAP.md` as references, and CLAUDE.md §10 auto-loads them — but they still describe SA JSON keys, the VPC Access connector, BFF-targeted cron, the GCE observability VM, and the old pipeline structure. An agent loading them mid-M17 gets contradicted. The full rewrite stays at S42 (post-reality); this story just makes the staleness impossible to miss **before any Terraform is written**.

**What to do (doc-only PR, doc gate applies):**
1. Add a banner to the top of each of the four docs: *"⚠️ Partially superseded by `plan/M17-CLOUD-DEPLOY.md` §0 (2026-07-07). On any conflict — SA keys, VPC connector, Cloud Armor+IAP, GCE observability VM, cron transport, pipeline structure — M17 wins. Full rewrite tracked as M17-S42."*
2. Sweep M17 itself: every `Docs to load` line citing one of the four gains the suffix `(reference only — M17 §0 wins)` where it doesn't already have it.
3. Do NOT rewrite doc content — that is S42's job, after the infrastructure exists.

**Acceptance criteria:**
- [ ] All four docs carry the banner
- [ ] Every M17 `Docs to load` reference to them is caveated
- [ ] No content changes beyond banners/caveats

**Dependencies:** none (must merge before any Wave 2 story starts)

---

## Wave 2 — Terraform (`infra/terraform/`)

> **Layout rule for all Wave 2 stories** — modules are generic and env-agnostic; envs compose them:
> ```
> infra/terraform/
> ├── modules/
> │   ├── network/  ├── database/  ├── storage/  ├── registry/  ├── secrets/
> │   ├── iam/      ├── pubsub/    ├── cloudrun-service/  ├── migrate-job/
> │   ├── scheduler/├── edge/      └── monitoring/
> └── envs/
>     ├── staging/   # backend "gcs" { bucket=ikaro-tfstate, prefix=envs/staging }
>     └── prod/      # backend "gcs" { bucket=ikaro-tfstate, prefix=envs/prod }
> ```
> Each env is a **separate root module with its own state** (fixes the shared-state bug in the old M15-S02). No `terraform workspace` usage. Providers pinned to the current major (`hashicorp/google` ≥ v6 and `cloudflare/cloudflare` — check the registry at implementation time). `required_version` pinned. **Version-constraint convention (settled in S11 review, per HashiCorp module conventions — don't reintroduce `~>` in modules):** child modules declare *minimums only* (`>= 7.0`, `required_version >= 1.15`); the env roots own the real pins (`~>` + committed `.terraform.lock.hcl`, Dependabot-updated). Settled versions as of 2026-07-16: google `~> 7.0` (7.40), cloudflare `~> 5.0` (5.22, declared only in `modules/edge`). Register the `terraform` ecosystem in Dependabot in S11 so provider pins receive update PRs instead of decaying into freezes (2026-07-08). Checkov must pass on every story (CI job from M01 already scans `.tf`). **Terraform unit tests (added 2026-07-08):** any module containing *logic* — variable `validation` blocks, `precondition`/`check` blocks, non-trivial locals (lookup maps, derived values) — ships native `terraform test` cases in `tests/*.tftest.hcl` per HashiCorp module conventions (D13/S01), using **`command = plan` + `mock_provider` only**: no credentials, no real resources, no cost. Thin declarative modules (plain resource wrappers with no logic) are exempt — a test that restates the config adds nothing. Tests run in the S24 PR job. Secret VALUES never appear in state/tfvars — Terraform creates secret *containers* only. Until S24 (infra pipeline) exists, applies run from the developer machine via `gcloud auth application-default login`; after S24, ONLY the pipeline applies.

---

### M17-S11 — Terraform skeleton: modules/envs layout + remote state ✅ Done

**Agent:** `devops`
**Complexity:** S
**Docs to load:** vendored HashiCorp skills (S01), M17 §0–§2

**Description:**
Create the folder structure above with empty-but-valid modules, per-env backends, shared variable conventions (`project_id`, `environment`, `region` default `southamerica-east1`, `labels`), and a root `infra/terraform/README.md` documenting: bootstrap prerequisites (S08), how to plan/apply locally pre-pipeline, state layout, the module dependency graph, and the **unit-test convention** (Wave 2 preamble): modules with logic carry `tests/*.tftest.hcl` (`command = plan` + mocked providers, zero cost), run via `terraform test`. Include one example test in the skeleton so every later story copies a working pattern instead of inventing one. Register the `terraform` Dependabot ecosystem in this story.

**Acceptance criteria:**
- [ ] `terraform init && terraform validate` pass in both envs against the real GCS backend
- [ ] `terraform plan` in staging shows an empty plan (no resources yet)
- [ ] The two envs demonstrably use different state prefixes (`terraform state pull` differs)
- [ ] Checkov + `terraform fmt -check` clean
- [ ] Example `tests/*.tftest.hcl` passes via `terraform test` with no credentials configured (proves the mocked-provider pattern)
- [ ] README covers run instructions, the unit-test convention, + “never apply prod manually after S24”

**Dependencies:** M17-S01, M17-S08

---

### M17-S12 — Network module (VPC, subnet, private services access, direct egress) ✅ Done

**Agent:** `devops`
**Complexity:** S
**Docs to load:** vendored skills; `docs/INFRASTRUCTURE_SETUP.md` (reference only — M17 §0 wins; its former network section was dropped in the lean rewrite)

**Description:**
`modules/network`: VPC `ikaro-vpc-{env}` (no auto subnets), subnet `ikaro-subnet-{env}` `10.0.0.0/24` in `southamerica-east1` (flow logs ON per Checkov; **`private_ip_google_access = true`** — required: the BFF egresses `ALL_TRAFFIC` through this subnet (S18), so its Google-API calls — OAuth token exchange, JWKS fetches — must ride Private Google Access), **private services access** peering range for Cloud SQL (`servicenetworking` connection), firewall: default-deny ingress; egress allowed. **No Serverless VPC Access connector** (D7) — Cloud Run services reference this subnet via direct VPC egress in S18. **No Cloud NAT at launch** (documented decision, 2026-07-07): the backend keeps `PRIVATE_RANGES_ONLY` egress so its non-Google calls (Brevo) go direct from Cloud Run's infrastructure, and the BFF calls only Google APIs (PGA) + the backend (VPC) — nothing needs a NAT path. Revisit only if a VPC-egressing service ever needs a non-Google external API. **This exact trigger fired and was missed:** M20-S05 (2026-08-25) added the BFF's first raw call to a non-Google third party (Cloudflare Turnstile's `siteverify`) without revisiting this decision, and it went undetected until a live staging incident (M20-S14, 2026-08-27) — every submission failed closed because the BFF's `ALL_TRAFFIC` egress had no NAT to route that call out. The fix needed no NAT after all: the backend's own `PRIVATE_RANGES_ONLY` egress (already reaching Brevo directly, per this same decision) could host the call instead, with zero new infrastructure — see `docs/ENGINEERING_RULES_INFRA.md` § Cloud Run `vpc_egress` mode determines third-party outbound reachability and `plan/M20-LEAD-FORM-MODULE.md` § M20-S14 for the full incident. The lesson for the *next* time this trigger fires: check whether an existing `PRIVATE_RANGES_ONLY` service can host the new call before reaching for Cloud NAT. *Settled in discovery (2026-07-17): PSA reserved range is auto-allocated `/16` (`prefix_length = 16`, name `ikaro-psa-range-{env}`); the module also outputs the servicenetworking connection (`private_services_connection`) so S13's database module can take an explicit graph dependency on the peering (module-composition practice — avoids `depends_on` on the module call); the module is composed in both env roots but applied to staging only — prod stays plan-only until S24/S37.*

**Acceptance criteria:**
- [ ] Applied to staging: VPC + subnet + PSA connection exist
- [ ] Subnet has `private_ip_google_access = true` (the BFF's Google-API calls under `ALL_TRAFFIC` egress depend on it — S18)
- [ ] No `google_vpc_access_connector` resource anywhere
- [ ] Flow logs enabled; Checkov clean
- [ ] Module has typed variables + outputs (`network_id`, `subnet_id`, `private_services_connection`) consumed by later modules

**Dependencies:** M17-S11

---

### M17-S13 — Cloud SQL module (PostgreSQL 17, private IP) ✅ Done

**Agent:** `devops`
**Complexity:** M
**Docs to load:** `docs/DATABASE_SCHEMA.md` (context), vendored skills

**Description:**
`modules/database`: instance `ikaro-db-{env}`, PostgreSQL 17, `var.db_tier` (staging `db-f1-micro`; **prod launches on `db-f1-micro` too per D12** — upgrade to `db-g1-small`/custom via tfvars change when the first paying tenant lands; document this in the module README including the brief restart the resize causes), `ipv4_enabled=false` + PSA network, `require_ssl=true`, daily backups 02:00 UTC retention 7, PITR enabled prod-only (`var.enable_pitr`), `deletion_protection=true` prod, **maintenance window pinned off-peak** (e.g. Sunday 06:00 UTC ≈ 03:00 São Paulo), **`disk_autoresize=true` + `disk_autoresize_limit`** (e.g. 30GB) so disk growth never hard-stops writes while cost stays bounded. Database `ikaro` created by Terraform. **The `ikaro` user and its password are NOT Terraform-managed** (decision revised 2026-07-07 — zero secret values in state, no exceptions; see §2): the activation runbooks (S27/S37) create them out-of-band:
```bash
PW=$(openssl rand -base64 32)
gcloud sql users create ikaro --instance=ikaro-db-<env> --password="$PW"
printf '%s' "$PW" | gcloud secrets versions add db-password --data-file=-
unset PW
```
Rationale: `tf-planner` (PR-mintable, S08) reads state; a Terraform-generated password would be exposed to any tampered PR workflow. Future option (documented in module README, not built): Cloud SQL IAM database authentication removes the password entirely, at the cost of a connector dependency in the app.

**Developer access (security):** no public IP ever. Local access via `cloud-sql-proxy` with IAM: grant `roles/cloudsql.client` to the admin identity; README snippet:
```bash
cloud-sql-proxy --auto-iam-authn ikaro-staging:southamerica-east1:ikaro-db-staging --port 5433
```

*Settled in discovery (2026-07-17):* (0) **Engine bumped PostgreSQL 15 → 17** — the original PG15 pick (`docs/TECH_STACK_DECISIONS` §6) dates to project inception (~2023, when PG16 was newly GA); this story is the first ever to provision a real Cloud SQL instance, so it's the cheapest possible moment (zero data, no migration) to correct the stale pin. PG18 was considered and set aside only for Cloud SQL-specific immaturity (support added 2026), not upstream risk. Local `docker/docker-compose.yml`, backend Testcontainers (`integration-global-setup.ts`), and every doc asserting "PostgreSQL 15" were updated in the same PR (`docs/TECH_STACK_DECISIONS`, `docs/TESTING_STRATEGY.md`, `docs/CI_CD_PIPELINE.md`, `docs/ARCHITECTURE.md`, `docs/DEPLOYMENT_STRATEGY.md`, `docs/INFRASTRUCTURE_TOOLING_MAP.md`, `docs/INFRASTRUCTURE_SETUP.md`, `infra/terraform/README.md`, `modules/database/README.md`, `plan/M00`, `plan/M01-CI-QUALITY-GATES*`, `plan/README.md`, `.copilot/context.md`) — the superseded M15 plan was excluded as historical and has since been deleted (recoverable from git history). (1) **Human DB access uses Cloud SQL IAM database authentication** — `cloudsql.iam_authentication` flag ON, admin identity registered as a `CLOUD_IAM_USER` via `var.iam_admin_user` (no password exists → zero secrets in state; the "future option, not built" note above now refers only to the *app runtime*, which keeps password auth via the S27 runbook). The email value is never committed (public repo): locally it comes from a gitignored `local.auto.tfvars`; post-S24 the pipeline supplies `TF_VAR_iam_admin_user` from a GitHub environment variable (noted in S24). (2) Provider v7 renamed `require_ssl` → `ssl_mode = "ENCRYPTED_ONLY"` (same intent, new attribute). (3) **Apply postponed** (cost decision): the module lands behind an `enable_database` flag at each env root — staging `false` (no instance, no charge) until S18/S27 needs the live DB (~$9/mo once flipped), prod `true` (prod stays plan-only regardless). Live-instance AC items (proxy login, backups in console) move to the S27 checklist.

**Connection capacity note:** `db-f1-micro` allows only ~25 connections, and every Cloud Run instance opens its own TypeORM pool — the invariant `backend max_instances × DB_POOL_SIZE ≤ ~80% of max_connections` is owned by S18. The connection scale-up ladder (verified against Cloud SQL docs, 2026-07-07) is: **(1)** pool math — day zero, free; **(2)** dedicated-core Enterprise tier + raise the `max_connections` database flag (RAM-bounded); **(3)** Enterprise Plus edition + **Managed Connection Pooling** (Google-managed PgBouncer — requires Enterprise Plus, ~$200–300+/mo/env, so ONLY when traffic justifies it): M17-S46. Never a self-hosted pooler VM at any rung.

**Acceptance criteria:**
- [ ] ~~Staging instance up, proxy login, backups in console~~ → **deferred to S27** (apply postponed, see discovery note); staging plan with `enable_database=false` stays empty for this module
- [ ] Prod plan shows the instance with PITR + deletion protection + IAM-auth flag; both env plans/validate clean
- [ ] Checkov clean (no public IP, SSL enforced)
- [ ] Module README documents the 3-rung connection ladder (pool math → tier + `max_connections` flag → Enterprise Plus + MCP, → S46) + proxy usage + the connection-math invariant

**Dependencies:** M17-S12

---

### M17-S14 — GCS storage module (uploads + public hotsite assets) ✅ Done

**Agent:** `devops`
**Complexity:** S
**Docs to load:** M115 IA § S01 (signed URL contract), backend `env.validation.ts` GCS_* vars

**Description:**
**This module was missing from the old M15 entirely.** The app requires two buckets (see `GCS_BUCKET_NAME`, `GCS_PUBLIC_BUCKET_NAME`, `GCS_PUBLIC_BASE_URL`):
- `ikaro-uploads-{env}` — **private** (uniform access, public-prevention enforced). Browser uploads go via V4 signed URLs (M115-S01), so the bucket needs a **CORS config** allowing `PUT`/`GET` from the web origin(s) with the headers the signed-URL flow uses (verify exact headers against `GcsSignedUrlAdapter`).
- `ikaro-public-{env}` — public-read objects (hotsite images): `allUsers: roles/storage.objectViewer`, CORS `GET` from `*`. `GCS_PUBLIC_BASE_URL=https://storage.googleapis.com` (host only — `GcsSignedUrlAdapter.getPublicUrl()` appends `GCS_PUBLIC_BUCKET_NAME` itself; a value that already includes the bucket name doubles it. Matches the env schema default and stays this way until S44 fronts the bucket with `img.ikaro.online`).
- Both: `southamerica-east1`, soft-delete default, lifecycle rule deleting incomplete multipart uploads after 7 days. (Age-based tiering + booking-photo retention/deletion is added later by M17-S45 — uploads bucket only; the public hotsite bucket is permanent.) Signed URLs require the backend runtime SA to have `roles/iam.serviceAccountTokenCreator` **on itself** (keyless signing via IAM signBlob — no key file in cloud; `GCS_KEY_FILE` stays a local-dev-only var). Verify the adapter supports keyless signing; if it insists on a key file, fix the adapter in this story (root-cause rule — no key-file workaround in cloud).
- **Uploads bucket also needs a `tmp/`-prefixed lifecycle rule** (`matches_prefix = ["tmp/"]`, `age = 2` days, `Delete`) — sourced from `docs/API_CONTRACTS.md`, additive to this story's own 7-day incomplete-multipart-upload rule and to M17-S45's separate `tenants/`-prefixed retention/tiering rules. Cleans up the app's `tmp/<tenantId>/...` staging convention (hotsite + booking-photo uploads not yet promoted to a permanent path) — TD22 ships the app-side staging/promotion logic independent of this bucket's existence, but the automatic-cleanup guarantee only takes effect once this rule is added here.

**Acceptance criteria:**
- [ ] Uploads bucket rejects public access; public bucket serves objects anonymously
- [ ] CORS verified with a real browser preflight against staging (after S27; leave a checklist item there)
- [ ] Keyless signed-URL generation confirmed working with the runtime SA (no JSON key anywhere)
  - ⚠️ Not verified as of 2026-07-17 — requires the M17-S17 SA + serviceAccountTokenCreator grant and a deployed backend (M17-S18) to test end-to-end; adapter code confirmed to have no key-file dependency (`gcs-signed-url.adapter.ts` falls through to ADC when `GCS_KEY_FILE` is unset).
- [ ] Org-policy exceptions from S07 step 7 (`iam.allowedPolicyMemberDomains` / `storage.publicAccessPrevention`) verified applied — the public bucket's `allUsers` grant fails without them
- [ ] Uploads bucket has a `tmp/`-prefixed lifecycle rule (age 2 days, Delete) per TD22, in addition to the 7-day incomplete-multipart-upload rule

**Dependencies:** M17-S11 (parallel with S12–S13)

---

### M17-S15 — Artifact Registry module (single registry, prod project) ✅ Done

**Agent:** `devops`
**Complexity:** S
**Docs to load:** `docs/DEPLOYMENT_STRATEGY.md` § Delivery model (reference only — M17 §0 wins)

**Description:**
`modules/registry`, instantiated **only in the prod env** (D8): Docker repo `ikaro-registry` in `southamerica-east1`. Cleanup policies (revised 2026-07-18, PR review — a KEEP policy alone never deletes anything, it only exempts matched versions from a DELETE policy, so retention requires **three** policies, not two): delete tagged versions >3 days (lowered from 7 on 2026-11-24 so the keep floor, not the age window, bounds retention), delete untagged versions >7 days, keep the 10 most recent versions per image regardless of tag state (`most_recent_versions` has no tag-state filter — a very recent untagged version can outlive the untagged rule until it ages out of this top-10 window; accepted, bounded edge case). **Revised 2026-07-23, M17-S26 cross-tool review:** the original 5-most-recent floor was too tight against staging's per-merge push frequency (`deploy-staging.yml` pushes a new tagged version on every merge touching `apps/**`/`packages/**`/the lockfile, independent of promote cadence) — as few as 5 staging merges after a prod promote could evict the exact image S26's "thorough" rollback path needs. Raised to 30 for real headroom, then **lowered to 10 on 2026-11-24** (registry had reached ~15 GB, ~R$8/month; no prod traffic yet — revisit before launch); `docs/RUNBOOKS.md`'s rollback section documents falling back to `rollback-production.yml`'s traffic-shift path (unaffected — works off already-deployed Cloud Run revisions, not the registry) if this floor is ever exhausted anyway. IAM (clarified in discovery, 2026-07-18 — S08's table named this role but it was never actually executed; closed out here as a manual grant): `ikaro-tf-deployer@ikaro-prod` gets `roles/artifactregistry.admin` on the project, granted **manually** via `gcloud`, same pattern as S08's other 8 deployer roles — Terraform can't grant this to its own applier starting from zero permissions. Fully Terraform-managed within this module (no further bootstrap needed): `ikaro-app-deployer@ikaro-staging` gets `roles/artifactregistry.writer` on the repo (cross-project — staging pushes the image later validated for prod, D8); each project's **Cloud Run service agent** (`service-<PROJECT_NUMBER>@serverless-robot-prod.iam.gserviceaccount.com`) — not the app runtime SAs (backend/bff/web, created later in S17) — gets `roles/artifactregistry.reader`, since that's the actual identity Cloud Run uses to pull images; only staging's needs an explicit grant (prod's same-project pull is automatic). `staging_project_number` enters as a plain non-secret var in `envs/prod/terraform.tfvars` (same treatment as `project_id`/`db_tier` — not gitignored). Images: `ikaro-backend:<sha>`, `ikaro-bff:<sha>`, `ikaro-web:<sha>` (single image, no per-env suffix — corrected 2026-07-22, `docs/DASHBOARD_FRONTEND_ARCHITECTURE.md`: this row originally documented a per-env `-staging`/`-prod` web build that TD29 removed the need for; see D8/S25/S26), `ikaro-otel-collector:<version>` (S34).

**Acceptance criteria:**
- [ ] `docker push` from a WIF-authenticated GitHub Actions run succeeds (staging deployer)
  - ⚠️ Not verified as of 2026-07-18 — required the M17-S24 infra/app pipeline (WIF-authenticated CI), which didn't exist yet at that date (S24 is now ✅ Done, so this verification has since become possible — left unticked until the evidence is recorded, e.g. by S27's staging validation); the module's IAM grant itself is confirmed via a live terraform plan against ikaro-prod.
- [ ] Cloud Run in the **staging** project can pull from the prod-project registry (cross-project reader verified)
  - ⚠️ Not verified as of 2026-07-18 — required M17-S18 (Cloud Run services module, not yet built at that date) to have a real staging Cloud Run service to test the pull against (S18 is now ✅ Done, so this verification has since become possible — left unticked until the evidence is recorded); the reader grant itself is plan-verified.
- [ ] Cleanup policies visible in console; Checkov clean
  - ⚠️ Not verified as of 2026-07-18 — Checkov clean confirmed (module + repo-wide); console visibility awaits the first real apply, deferred to S24/S37 per M17 §0.

**Dependencies:** M17-S11

**Bootstrap prerequisite (closed 2026-07-18):** `ikaro-tf-deployer@ikaro-prod` manually granted `roles/artifactregistry.admin` — verified via `gcloud projects get-iam-policy` before the grant (S08's own table described it but it was never applied).

---

### M17-S16 — Secret Manager module (full live catalog) ✅ Done

**Agent:** `devops`
**Complexity:** S
**Docs to load:** `apps/backend/src/config/env.validation.ts` + `apps/bff/src/config/env.validation.ts` (SOURCE OF TRUTH), M115 IA

**Description:**
Terraform creates secret **containers** only in this story — `outputs.tf` exports `secret_ids`/`secret_names` (real Terraform outputs). The consumer column in the table below is **documentation, not a Terraform artifact** — S17 cannot loop over this Markdown table programmatically; `modules/iam` (deleted since — see S17's superseded-location note; its bindings now live in `infra/terraform/foundation/modules/runtime-identities/`) maintained its own local map (secret → SA) mirroring this table by hand, and **the actual per-SA `roles/secretmanager.secretAccessor` bindings are S17's responsibility** (see the module graph in `infra/terraform/README.md`). Keep S17's map and this table in sync manually when either changes. ALL secret values are populated manually via the S27/S37 runbooks — no exceptions (§2). The old M15-S06 list (7 secrets) is stale; the catalog derives from the live env schemas:

| Secret | Consumer | Notes |
|---|---|---|
| `db-password` | backend, migrate job | value populated out-of-band in the S27/S37 runbooks (never via Terraform — §2) |
| `jwt-secret` | backend, BFF, web | same value all three (web verifies JWT in layouts) |
| `internal-api-key` | backend, BFF, relay VM | M115-S03 shared secret — `InternalApiGuard` is registered only in the backend and gates BFF→backend calls; the relay VM reads it through its own service account for UC-024; web is NOT a consumer |
| `platform-admin-key` | backend, relay VM | UC-024 provisioning; the relay VM reads it through its own service account |
| `hotsite-revalidate-secret` | backend, web | ISR on-demand revalidation |
| `google-oauth-client-id` / `google-oauth-client-secret` | BFF | per-env values (S10) |
| `brevo-smtp-key` | backend | per-env keys (S10) |
| `cloudflare-api-token` | infra pipeline (S22), CI purge (S41), backend (S40 runtime) | prod only; provisioned with the edge module (S22/S23 — DNS:Edit scope), scope extended for cache purge + SSL for SaaS when S40/S41 land. Two homes, both intentional (2026-07-08): GitHub environment secret for pipelines (S23/S24); this Secret Manager container for runtime consumers (the S40 verification adapter calls the Cloudflare API from the backend) |

Non-secret config (`EMAIL_ADAPTER`, `EMAIL_FROM`, `FRONTEND_URL`, `ALLOWED_ORIGINS`, `GCS_*` names/URLs, `PUBSUB_*`, `LOG_LEVEL`, `JWT_EXPIRES_IN`, `ENABLE_DEV_AUTH`, `BACKEND_INTERNAL_URL`, `NEXT_PUBLIC_*`) goes as plain env vars in the Cloud Run module (S18) — not secrets. IAM: each runtime SA gets `roles/secretmanager.secretAccessor` **per secret it consumes** (loop over an explicit map — no project-wide grant) — **this binding is created in S17**, which hand-maintains its own local consumer map mirroring this table (not a shared Terraform artifact — see note above).

**Acceptance criteria:**
- [ ] All containers exist in staging after apply; **zero secret values in Terraform state — no exceptions** (`terraform state pull | grep -i` spot-check for known value patterns)
- [ ] `outputs.tf` exposes secret ids keyed by name, consumable by S17 (accessor bindings) and S18 (`secret_key_ref`)
- [ ] A `SECRETS.md` in `infra/terraform/` maps secret → consumers → rotation procedure
- [ ] Checkov clean (rotation finding suppressed with documented rationale if flagged)

(Per-secret, per-SA accessor bindings are verified as part of S17's own acceptance criteria, not here — S16 has no SA to bind against yet.)

**Dependencies:** M17-S11

**Extended by S20 (story-discovery, 2026-07-20):** the `db-password` row's "migrate job" consumer was aspirational when this story closed — the actual `db-migrator-password` secret container (a distinct DDL-capable credential, matching `docker/init-db.sh`'s `ikaro_migrator`/`ikaro_app` role split) is added to `base_secret_ids` by S20, not here.

---

### M17-S17 — IAM module (runtime service accounts, least privilege) ✅ Done

**Agent:** `devops`
**Complexity:** S
**Docs to load:** M17 §2 security model

**Description:**
> **Superseded location:** `modules/iam` was deleted (dead code, M19-S02); the runtime service accounts now live in `infra/terraform/foundation/modules/runtime-identities/` and their bindings in `infra/terraform/foundation/modules/workload-iam/`. The text below is the original design.

`modules/iam`: three runtime SAs per env — `ikaro-backend@`, `ikaro-bff@`, `ikaro-web@` — plus `ikaro-pubsub-invoker@` (the identity Pub/Sub push mints OIDC tokens as; the Pub/Sub **service agent** needs `iam.serviceAccountTokenCreator` on it — granted in S19). **No custom Scheduler SA** (corrected 2026-07-08): `pubsub_target` Scheduler jobs cannot run as a user SA — the **Cloud Scheduler service agent** performs the publish and gets `pubsub.publisher` on the three cron topics (S21). Takes `secret_ids` (the map output by S16's `modules/secrets`) as an input variable to reference the actual secret resources when granting per-SA accessor roles.

**Scope split (clarified in discovery, 2026-07-18):** this module creates the 4 SAs and every binding resolvable against resources that already exist (S14 buckets, S16 secrets, project-level roles, self-grants). Bindings targeting resources created by *later* stories are documented in the table below for the full picture, but are actually created by the module that owns the target resource — `run.invoker` on a specific Cloud Run service is **S18's** (which already depends on S17 for the principal to exist); `pubsub.publisher` on a specific topic is **S19's** (same reasoning, transitively after S17 via S18).

| SA | Roles |
|---|---|
| backend | `cloudsql.client`, `pubsub.publisher` (its topics — granted in S19, once topics exist), per-secret accessor, `storage.objectAdmin` on the two buckets, `iam.serviceAccountTokenCreator` on itself (signed URLs), `cloudtrace.agent`, `monitoring.metricWriter` |
| bff | per-secret accessor, `cloudtrace.agent`, `monitoring.metricWriter`, `run.invoker` on backend service (granted in S18, once the service exists) |
| web | per-secret accessor (jwt/revalidate — not internal-api-key, web isn't a consumer per the S16 catalog), `run.invoker` on BFF (granted in S18, once the service exists; not strictly needed while BFF is public, but harmless) |
| pubsub-invoker | `run.invoker` on backend (granted in S18, once the service exists; push delivery) |
| Cloud Scheduler **service agent** (not a custom SA) | `pubsub.publisher` on the three cron topics (granted in S21) |

No SA gets `roles/editor`/`roles/owner`. No keys (org policy enforces).

**Acceptance criteria:**
- [ ] All bindings resolvable now (SA creation + project-level roles + secret/bucket/self grants) applied; `gcloud projects get-iam-policy` diff matches this module's subset of the table — the `run.invoker`/topic-scoped `pubsub.publisher` rows are verified in S18/S19/S21 respectively, not here
  - ⚠️ Not verified as of 2026-07-18 — no real apply has happened yet (staging apply deferred to S24/S27 pipeline activation); the module itself is plan-verified against live ikaro-staging/ikaro-prod (24/25 resources to add, matching expected counts exactly).
- [ ] Backend SA can NOT read secrets it doesn’t consume (spot check)
  - ⚠️ Not verified as of 2026-07-18 — requires a live apply to spot-check against; the exclusion is encoded as a unit test instead (web_excludes_internal_api_key, bff excludes db-password/platform-admin-key, etc. — all pass).
- [ ] Checkov clean

**Dependencies:** M17-S11, M17-S16

**Extended by S20 (story-discovery, 2026-07-20):** this module's 4 SAs do not include a migrate-job identity. A 5th SA, `ikaro-migrate@`, is added by S20 — dedicated rather than reusing `ikaro-backend@`, so the migration Job gets only `roles/cloudsql.client` + `db-migrator-password` accessor, not backend's unrelated Pub/Sub/GCS/self-signing grants.

---

### M17-S18 — Cloud Run services module (backend internal, sidecar-ready) ✅ Done

**Agent:** `devops`
**Complexity:** L
**Docs to load:** M17 §0–§2; Dockerfiles in `apps/*/Dockerfile`; both `env.validation.ts` files

**Description:**
`modules/cloudrun-service` (generic: image, env map, secret map, SA, ingress, resources, probes, VPC egress, optional sidecar) + per-env composition of the three services. Until the first pipeline deploy, use a placeholder public image (e.g. `gcr.io/cloudrun/hello`) with probes relaxed via a `bootstrap_mode` variable — flipped off in S27. `lifecycle { ignore_changes = [template[0].containers[0].image] }` on app containers: **the pipeline owns the image, Terraform owns everything else** (prevents every future `terraform apply` from rolling back deploys).

Key settings:
- **backend:** ingress `INGRESS_TRAFFIC_INTERNAL_ONLY`; direct VPC egress (network+subnet from S12, egress `PRIVATE_RANGES_ONLY`); `min=0,max=10` staging / `min=0,max=20` prod (push model makes min=0 safe — D2); CPU 1 / 512Mi; probes (**Cloud Run has startup + liveness probes only — no readiness probe**): startup probe `/health/ready` (gates new instances on real dependencies), liveness `/health/live`; a running instance that loses the DB is **not** pulled from rotation (Cloud Run cannot do that) — the S35 5xx/uptime alerting is the mitigation; env per backend schema incl. `PUBSUB_CONSUMER_MODE=push`, `PUBSUB_AUTO_CREATE=false`, `PUBSUB_PUSH_AUDIENCE=<own run URL>/pubsub/push`, `PUBSUB_PUSH_SERVICE_ACCOUNT=ikaro-pubsub-invoker@…`; secrets via `value_source.secret_key_ref`. `--no-allow-unauthenticated` + `run.invoker` for bff/pubsub-invoker SAs (IAM layer on top of internal ingress).
  - **Missing operator IAM grant (discovery finding, 2026-07-18; superseded 2026-07-24, TD32):** §2's security model at the time described `gcloud run services proxy ikaro-backend` as the access path for tenant provisioning (UC-024), but no story anywhere in this plan actually granted `roles/run.invoker` on the backend service to a human operator identity — S17's `run.invoker` grants are all service-account-to-service-account (bff/web/pubsub-invoker), and S13's `iam_admin_user` is scoped only to Cloud SQL IAM DB auth, an unrelated mechanism. This module added that grant — `admin@ikaro.online` (the operator identity from S07's bootstrap) — directly on the backend Cloud Run service, the same way S15 handles `ikaro-tf-deployer@`'s manual admin grant. **TD32 later proved the underlying premise wrong**: `gcloud run services proxy` never actually worked as an access path regardless of this grant (`ingress: internal` blocks it at the network layer, before IAM is even checked). This grant on `admin@ikaro.online` itself is still live (untouched by TD32 — removing an existing human grant was a separate, not-requested change) but no longer does anything useful, since the human never directly calls the backend anymore; the relay VM's own service account has its own separate `run.invoker` grant (`envs/*/main.tf`'s `cloudrun_backend` invoker list) and does the actual invoking today. See D4/§2's current rows for the real mechanism. Note this is IAM-only reachability: `PlatformAdminGuard`'s own `PLATFORM_ADMIN_KEY` check uses `X-Platform-Admin-Key`; it is a separate, second gate on top.
- **bff:** public (`INGRESS_TRAFFIC_ALL` staging; `INTERNAL_AND_CLOUD_LOAD_BALANCING` prod once S22 lands); allow-unauthenticated (app does its own auth — requires the S07 step-7 org-policy exception: allow-unauthenticated is an `allUsers` grant on `run.invoker`, blocked by default domain-restricted sharing on new orgs; same applies to web); VPC direct egress with **`ALL_TRAFFIC`** (fixes a would-break-staging gap found 2026-07-07: `*.run.app` resolves to public Google IPs, so `PRIVATE_RANGES_ONLY` would route the backend call outside the VPC — it would arrive as external traffic and internal ingress would reject it; under all-traffic egress the BFF's Google-API calls ride the subnet's Private Google Access — S12); `BACKEND_INTERNAL_URL=https://<backend run URL>` (internal ingress accepts VPC-originated calls to the run.app URL); CPU 1 / 512Mi; `min=0`. Also grant `run.invoker` on this service to the **web** SA (S17 — not strictly needed while BFF is public, but harmless; completes the run.invoker set alongside backend's bff/pubsub-invoker grants above, discovery finding 2026-07-18).
- **web:** public (same ingress split as BFF); 256Mi; `min=0`; env: `NEXT_PUBLIC_*` are **build-time** — runtime copies exist only for server-side code; see S26 for the per-env image consequence.
- **Probe paths per service (discovery finding, 2026-07-19):** backend has no global route prefix — probes target `/health/live`/`/health/ready`. **BFF sets `app.setGlobalPrefix('v1')`** (`apps/bff/src/main.ts`) — its probes must target `/v1/health/live` and `/v1/health/ready` (confirmed by the BFF Dockerfile's own `HEALTHCHECK` line, which already uses `/v1/health/live`). **web differs further:** web health lives under Next.js route handlers — probes must target `/api/health/live` and `/api/health/ready` (S04). A wrong probe path = a service that never turns READY.
- All three: `APP_ENV` set per environment (`staging`/`production` — S06 deployment identity; `NODE_ENV=production` in both), sidecar support wired (container list accepts an optional collector sidecar — activated in S34), `max_instance_request_concurrency` default, second-gen execution environment, labels (`env`, `service`, `managed-by=terraform`).

**Env-var contract check (added 2026-07-08):** the Terraform env/secret maps must mirror the app schemas (`env.validation.ts` is the source of truth — S16), and nothing enforces that today; the failure mode is a startup error discovered at deploy time. Follows the same script+JSON-catalog+CI-diff-check pattern S19 will also use for Pub/Sub (not literal reuse — S19 depends on this story, not the other way around). **New workspace package `packages/infra-scripts`** (discovery finding, 2026-07-19 — `scripts/` today is shell-only and outside any pnpm workspace/test runner; this package establishes the convention S19 reuses): `packages/infra-scripts/src/env-contract.ts`, with its own `.spec.ts` per repo rule, exports the cloud-required keys from both `apps/backend/src/config/env.validation.ts` and `apps/bff/src/config/env.validation.ts` and cross-checks them against this module's env + secret map keys; wired as a new step in `pr-quality.yml`; CI fails on mismatch (allowlist for local-only vars like `GCS_KEY_FILE`). This converts "added a var in code, forgot Terraform" from a failed staging deploy into a failed PR.

**Connection-math invariant (owned here):** backend env sets `DB_POOL_SIZE=3` (S06 wires it into TypeORM); the module asserts — via a `variable { validation {} }` on `max_instance_count` (a `check` block was considered and rejected: confirmed empirically, 2026-07-19, that a failing `check` assertion only warns and still exits 0) — that `backend max_instances × DB_POOL_SIZE × 2 ≤ 0.8 × max_connections` of the chosen `db_tier` (tier→max_connections map encoded as a local). **The ×2 is a rollout-overlap factor, corrected 2026-07-19 against a real staging apply:** the service-level (combined) `scaling` block is required — Cloud Run's `template.scaling` is per-revision and auto-defaulted to an uncontrolled `10` when unset — but Google's own docs confirm the service-level cap is *still* enforced per-revision underneath, so two revisions (old + new) can each independently reach it during a deploy; the invariant must assume the documented worst case, not steady state. Launch numbers: `3 instances × 3 × 2 = 18 ≤ 20` (80% of 25 on f1-micro) — so launch caps backend at `max_instances=3` until the tier upgrade (D12 note; this halves the originally-planned `max_instances=6`, which was steady-state-only and does not survive the rollout-overlap correction). Raising max_instances without raising the tier (or enabling S46 MCP) must fail `terraform plan`. **Encoded permanently (2026-07-08, corrected 2026-07-19) as `tests/connection_math.tftest.hcl`** (Wave 2 preamble rule): `command = plan` + `mock_provider "google"` cases — valid combination (`max_instances=3`) plans clean; `max_instances=6` (the old value) now fails, proving the rollout-overlap factor is load-bearing, not just documentation; `max_instances=20` on f1-micro fails with the descriptive error; the tier→max_connections map covers every tier named in the S13 ladder. No credentials or resources involved; runs in the S24 PR job and protects the invariant when S46 later rewrites the math.

**Acceptance criteria:**
- [ ] Staging apply: 3 services READY on placeholder images
- [ ] Connection-math precondition encoded in `tests/connection_math.tftest.hcl` (`command = plan`, mocked provider): valid combo passes, `max_instances=20` on f1-micro fails with a descriptive error — green via `terraform test` with zero credentials
- [ ] Backend has NO public URL access: unauthenticated fetch of its run.app URL from the internet fails; a request from the BFF container succeeds (verify post-S27 — checklist item there)
- [ ] BFF egress mode is `ALL_TRAFFIC`; the BFF→backend call demonstrably traverses the VPC (internal ingress accepts it — verify post-S27 alongside the item above)
- [ ] `terraform plan` after a manual `gcloud run deploy` shows NO image drift (ignore_changes works)
- [ ] All secret env vars are `secret_key_ref` (zero plaintext secrets in state for these)
- [ ] Env-contract check wired into CI with its spec: removing a var from the Terraform map (temp change) fails the check; local-only vars allowlisted
- [ ] Checkov clean
- [x] Relay VM service account granted `run.invoker` on the backend service; the bundled provisioning script reaches the internal backend from inside the VPC (verified through the TD32 relay flow; direct `gcloud run services proxy` is intentionally unsupported)

**Dependencies:** M17-S12, S13, S14, S15, S16, S17, **S47** (BFF must attach ID tokens before the backend goes `--no-allow-unauthenticated`, or staging breaks at S27)

---

### M17-S19 — Pub/Sub module (topics/subs generated from the code’s event catalog) ✅ Done

**Agent:** `devops` + `backend-ts`
**Complexity:** M
**Docs to load:** `docs/DOMAIN_EVENTS.md`, S02 implementation, `gcp-pubsub-event-bus.adapter.ts`

**Description:**
Terraform must mirror the adapter’s naming **exactly**: topic `ikaro-{EventName}`, subscription `ikaro-{EventName}-{consumer}`, DLQ topic `ikaro-{EventName}-{consumer}-dlq`. The old M15-S08 event list is stale (live catalog: 17 domain events incl. `BookingInfoSubmitted`, `BookingRescheduled`, `BookingReminderDueToday`, `AdminDailyScheduleReminder`, `PointsExpiringSoon`, `ServicePointsEarned`, `StaffActivated`, …).

**What to build:**
1. **Sync source:** a small script `packages/infra-scripts/src/pubsub-catalog.ts` (same workspace package S18 establishes for `env-contract.ts` — discovery finding, 2026-07-19) that scans the backend for registered subscriptions — both the adapter's `subscribe()` call sites (domain events) and `registerTrigger()` call sites (cron, S03) — and emits `infra/terraform/pubsub-catalog.json` (`[{ event, consumers: [] }]`). The Terraform module consumes this JSON via `jsondecode(file(...))` + `for_each`. CI check (add to `pr-quality.yml` or a tiny script run in `/pre-pr`): regenerating the JSON produces no diff — **an event/consumer added in code without regenerating the catalog fails CI** (this is the mechanism that prevents Terraform drift forever). **The scanner itself ships a `.spec.ts` in the same commit (added 2026-07-08 — repo rule):** detects a `subscribe()`/`registerTrigger()` call site, deterministic ordering, one event with multiple consumers — a scanner that silently misses a registration pattern would pass the no-diff check while leaving a subscription unprovisioned, the exact failure this mechanism exists to prevent.
2. **Per subscription:** push config → `https://<backend run URL>/pubsub/push` with `oidc_token { service_account_email = ikaro-pubsub-invoker }` (audience defaults to the URL), `ack_deadline_seconds=60`, retry `minimum_backoff=10s`/`maximum_backoff=600s`, DLQ with `max_delivery_attempts=5`, message retention 7 days. Pub/Sub service agent needs `pubsub.publisher` on each DLQ topic, `pubsub.subscriber` on the source, **and `roles/iam.serviceAccountTokenCreator` on `ikaro-pubsub-invoker`** — Pub/Sub (not the SA itself) mints the OIDC push tokens; without this grant every push delivery fails auth (known gotchas — grant all three in the module; token-creator added 2026-07-08). **Also grant `ikaro-backend@` `pubsub.publisher` on each source topic it publishes to** (discovery finding, 2026-07-18 — no prior story claimed this; the backend's own outbox publisher needs it to call `topic.publish()` at all. `ikaro-backend@` already exists by this point, S17 → S18 → S19).
3. **Cron topics:** `ikaro-cron-reminders` (booking, `*/30 * * * *`), `ikaro-cron-loyalty-expiry` (loyalty daily expiry, `0 2 * * *`), `ikaro-cron-loyalty-expiry-warning` (loyalty weekly warning, `0 6 * * 1`) — three topics as of S03 (S03 splits the previously-bundled controller calls into independent trigger handlers, and keeps loyalty's two concerns on their pre-existing separate cadences rather than merging them). `ikaro-cron-reminders` gets **two** independent push subscriptions; the two loyalty topics get **one** subscription each. All four subscriptions use the *same* shared push config as point 2 above (`/pubsub/push`, not a dedicated cron URL): `ikaro-cron-reminders-booking-reminder`, `ikaro-cron-reminders-booking-admin-schedule-reminder`, `ikaro-cron-loyalty-expiry-loyalty-expire-points`, `ikaro-cron-loyalty-expiry-warning-loyalty-notify-expiring-points`. **Not a fixed count (added 2026-07-11, TD24 cross-reference):** this list is not hardcoded in Terraform — the scanner in point 1 derives it from actual `registerTrigger()` call sites, so it grows automatically as new triggers are registered in code. `docs/DOMAIN_EVENTS.md` (S01) adds a 4th trigger, `cron-outbox-relay`, registered the same way as the three above — once that story lands, the scanner picks it up with zero Terraform logic change here. Don't read "three topics" as a ceiling this module enforces.
4. **DLQ handling contract (review finding, 2026-07-07 — this is the decision, not an open question):** DLQs are **alert-only, never consumed by code**. No handler subscribes to a DLQ topic. Flow: S35 alerts on depth > 0 → operator inspects via `gcloud pubsub subscriptions pull <dlq>-inspect` (Terraform creates one pull subscription per DLQ topic for inspection, otherwise messages on a subscriberless topic are silently dropped after retention) → fix root cause → replay by re-publishing the original envelope to the **source** topic (handler idempotency via `eventId` makes replay safe). Payload in the DLQ is the unmodified original envelope. Ownership: platform operator. The replay runbook lands in `docs/RUNBOOKS.md` (S37 item).
5. DLQ depth is alerted on in S35.

**Acceptance criteria:**
- [ ] `pnpm pubsub:catalog` regenerates the JSON deterministically; CI fails on stale catalog (prove with a deliberate temp change)
- [ ] Scanner unit spec green (`subscribe()` detection, deterministic order, multi-consumer event)
- [ ] Staging apply: every topic/sub/DLQ exists; names byte-identical to what the adapter registers
- [ ] Push subs carry OIDC config with the invoker SA
- [ ] Dual audience validation verified (the backend is `--no-allow-unauthenticated`): the push token must pass **both** Cloud Run's IAM check (audience = service URL or a configured custom audience) and the app guard (`PUBSUB_PUSH_AUDIENCE` = full push URL). Pub/Sub defaults the audience to the full endpoint URL (path included) — if Cloud Run rejects a path-suffixed audience, set `oidc_token.audience` explicitly and align both layers (exercise in staging, S27)
- [ ] Pub/Sub service-agent IAM in place: DLQ publisher/subscriber grants + `tokenCreator` on the invoker SA (a push token demonstrably mints)

**Dependencies:** M17-S02, M17-S18 (backend URL)

---

### M17-S20 — Migration Cloud Run Job ✅ Done

**Agent:** `devops` + `backend-ts`
**Complexity:** M
**Docs to load:** `apps/backend/package.json`, `apps/backend/Dockerfile`, `docker/init-db.sh`

**Description:**
Migrations run as Cloud Run Job `ikaro-migrate` (backend image, command override) — inside the VPC, so private Cloud SQL is reachable. **Known blocker to fix first:** `migration:run` currently uses `typeorm-ts-node-commonjs -d src/shared/database/data-source.ts` — dev-only (needs ts-node + `src/`, neither in the prod image).

**What to implement:**
1. **App side:** add `migration:run:prod` running the plain `typeorm` CLI against **compiled** output: `typeorm migration:run -d dist/shared/database/data-source.js`. Confirmed in story-discovery (2026-07-20) — no further verification needed: `typeorm` is already a `dependencies` entry in `apps/backend/package.json` (survives `pnpm deploy --prod`); the Dockerfile's runner stage already copies `dist/` as an explicit step separate from the pnpm-deploy output; `data-source.ts`'s entity/migration globs already use `__dirname`-relative, dual-extension (`{.ts,.js}`) patterns, so no code change is needed there. The runtime image has no `pnpm`/`corepack` (builder-stage only) — the command MUST invoke `node node_modules/typeorm/cli.js` directly, never a pnpm script.
2. **Secret Manager (extends S16's `modules/secrets`):** add `db-migrator-password` to `base_secret_ids` — a distinct DDL-capable credential for the `ikaro_migrator` Postgres role (mirrors `docker/init-db.sh`'s existing `ikaro_migrator`/`ikaro_app` split; `data-source.ts` already requires `DB_MIGRATOR_USER`/`DB_MIGRATOR_PASSWORD`, not the app's `DB_USER`/`DB_PASSWORD`). Value populated out-of-band by the S27/S37 runbooks like every other secret (§2); those runbooks also gain a step to create the `ikaro_migrator` role itself.
3. **IAM (extends S17's `modules/iam` — superseded: that module was later deleted, M19-S02; the `ikaro-migrate@` identity and its grants now live in `infra/terraform/foundation/modules/runtime-identities/`):** new dedicated `ikaro-migrate@` service account — not a reuse of `ikaro-backend@` (decided in story-discovery, 2026-07-20: reusing backend's SA would hand the migration Job unrelated `pubsub.publisher`/`storage.objectAdmin`/self-signing grants it has no use for). Grants: `roles/cloudsql.client` + `roles/secretmanager.secretAccessor` on `db-migrator-password` only (add a `migrate` key to `secret_accessors_base`, mirroring the existing per-SA map).
4. **Terraform (`modules/migrate-job`):** Cloud Run Job, backend image (placeholder until first deploy; same `ignore_changes` on image), command `["node","node_modules/typeorm/cli.js","migration:run","-d","dist/shared/database/data-source.js"]`, `ikaro-migrate@` SA (step 3), VPC direct egress, `DB_MIGRATOR_USER=ikaro_migrator` env var + `db-migrator-password` secret ref, `max_retries=0` (a failed migration must fail loudly, not retry into a half-applied state), timeout 10m. **Mirror S18's `bootstrap_mode` gating** (decided in story-discovery, 2026-07-20): skip secret-backed env vars until `bootstrap_mode=false` (S27/S37) — same reasoning as `cloudrun-service`: the secret container exists with zero versions until the activation runbooks run, and Cloud Run resolves `secret_key_ref` at revision-creation time, not lazily.
5. **Local verification:** run the job image against the local Postgres (`docker run --network` with compose) proving compiled-mode migrations work before any cloud execution.

**Acceptance criteria:**
- [ ] `docker run <backend-image> node node_modules/typeorm/cli.js migration:run -d dist/...` succeeds against local Postgres (all migrations apply; idempotent on re-run: “No migrations are pending”)
- [ ] Staging job executes successfully via `gcloud run jobs execute ikaro-migrate --wait` (checklist item in S27 once the real image exists)
  - ⚠️ Not verified as of 2026-07-20 — cannot execute yet: staging Cloud SQL doesn't exist (`enable_database=false`) and no real backend image exists in Artifact Registry (only the bootstrap placeholder). The Job resource, its dedicated `ikaro-migrate@` SA, and `db-migrator-password` secret container are already live in `ikaro-staging` as of this story's apply (2026-07-20, `terraform apply`: 6 added/0 changed/0 destroyed) — S27 only needs to populate the secret's real value and execute the job against the newly created DB, not re-create any of these resources.
- [ ] Failure exit code ≠ 0 propagates (test with a temporarily broken migration in a scratch DB)
- [ ] `max_retries=0` confirmed in the job spec
- [ ] `db-migrator-password` secret container exists (S16 catalog); `ikaro-migrate@` SA exists with exactly `cloudsql.client` + `db-migrator-password` accessor — spot-check it can NOT read `db-password` or any other secret
- [ ] `modules/migrate-job` gates secret-backed env vars behind `bootstrap_mode`, matching `modules/cloudrun-service`

**Dependencies:** M17-S13, M17-S18

---

### M17-S21 — Cloud Scheduler module ✅ Done

**Agent:** `devops`
**Complexity:** S
**Docs to load:** UC-018/019/020, S03

**Description:**
`modules/scheduler`: four jobs publishing to the cron topics (S19). **Corrected 2026-07-08:** Pub/Sub-target Scheduler jobs have no service-account field (that option exists only for HTTP targets) — the publish is performed by the **Cloud Scheduler service agent** (`service-<project#>@gcp-sa-cloudscheduler.iam.gserviceaccount.com`), which the module grants `pubsub.publisher` on the cron topics. **Corrected 2026-07-09 (mid-S03 discovery):** loyalty's two concerns keep their pre-existing separate cadences from the pre-M17 docs — merging them onto one weekly job would have silently regressed actual point expiry from daily to weekly (an already-expired entry staying visible/spendable in a customer's balance for up to 6 extra days):
- `ikaro-cron-reminders`: `*/30 * * * *`, timezone `UTC` (the job itself resolves each tenant’s local 06:00 window — implemented in M11)
- `ikaro-cron-loyalty-expiry`: `0 2 * * *`, `UTC` (daily — decrements `loyalty_balances.current_points` for already-expired entries)
- `ikaro-cron-loyalty-expiry-warning`: `0 6 * * 1`, `UTC` (weekly, Mondays — `PointsExpiringSoon` heads-up)
- `ikaro-cron-outbox-relay`: schedule from `var.outbox_relay_schedule`, default `*/5 * * * *`, `UTC` (added 2026-07-11, TD24 cross-reference — see `docs/DOMAIN_EVENTS.md` S01/D3: the outbox sweep + retention GC tick, consumed by `OutboxRelayTriggerHandler`). Unlike the three jobs above, this one is **not** auto-discovered by S19's scanner-driven topic list being reflected here manually — the job itself must still be hand-authored in this module the same way the other three are, since Scheduler jobs (cadence + topic target) aren't derived from the code scan the way subscriptions are.
Pub/Sub target (not HTTP): `pubsub_target { topic_name, data = base64("{}") }`.

**Acceptance criteria:**
- [ ] All four jobs created; `gcloud scheduler jobs run ikaro-cron-reminders` → message lands on the topic → both subscriptions push to `/pubsub/push`, each dispatched to its own trigger handler (verify post-S27; checklist there)
  - ⚠️ Not fully verified as of 2026-07-20 — all 4 jobs confirmed live in `ikaro-staging` (`gcloud scheduler jobs list`), correct schedules/topics; end-to-end dispatch through the push subscriptions is deferred to S27 as this AC's own note states (staging backend is still the bootstrap placeholder image).
- [ ] Jobs exist in both envs (staging cron is real: reminder emails go to test users — acceptable; note in README)
  - ⚠️ Not verified as of 2026-07-20 — staging applied and confirmed live; prod's `module.scheduler` stays composed-but-not-applied until S24/S37, same as every other Wave-2 module (`migrate_job` et al.).
- [ ] Scheduler service agent holds `pubsub.publisher` on all four topics; no unused custom Scheduler SA exists

**Dependencies:** M17-S19

---

### M17-S22 — Edge module (prod): Global ALB + serverless NEGs + Cloudflare DNS ✅ Done

**Agent:** `devops`
**Complexity:** L
**Docs to load:** M17 §0 D5/D11, S09 runbook

**Description:**
`modules/edge`, instantiated **prod only**: global external Application LB → two serverless NEGs (web, bff). Host routing: `ikaro.online` + `www.ikaro.online` → web NEG; `bff.ikaro.online` → bff NEG. Google-managed certificate (Certificate Manager) for the three hostnames — **DNS authorization** validation (works while Cloudflare proxies traffic; load-balancer authorization would not). The DNS-authorization CNAME records created at Cloudflare must be **DNS-only (unproxied / gray-cloud)** — a proxied validation record breaks issuance (2026-07-08). HTTP→HTTPS redirect. Cloudflare side (terraform `cloudflare` provider with the S09 token, in the prod env root): proxied A/AAAA (or CNAME) records for the three hostnames → LB IP; `www` → apex redirect via Cloudflare rule. Update prod service ingress to `INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER` (S18 variable — corrected 2026-07-19 against the real `google_cloud_run_v2_service` v2 API enum; `INTERNAL_AND_CLOUD_LOAD_BALANCING` was the old v1/Knative annotation string, not a valid v2 value). Set prod `ALLOWED_ORIGINS=https://ikaro.online`, `FRONTEND_URL=https://ikaro.online`, `GOOGLE_CALLBACK_URL=https://ikaro.online/v1/auth/google/callback`.

**Gateway/cookie note (TD35):** browser traffic must use the same-origin
`https://ikaro.online/v1/*` gateway, with `/v1/*` routed to the BFF and all
other paths routed to web. The BFF must issue a host-only `__Host-access_token`
cookie through that route; it must not rely on `bff.ikaro.online` sharing a
cookie with `ikaro.online`. Staging uses the same public `/v1` contract via the
web-side gateway until it has edge path routing.

**Acceptance criteria:**
- [ ] `curl https://bff.ikaro.online/v1/health/ready` and `https://ikaro.online/api/health/live` return 200 through Cloudflare (post-S37 for real; plan-only in this story if prod not yet applied — story is complete when prod plan is clean and staging-style validation of the module is documented)
- [ ] Cert active for all three hostnames; SSL Labs grade A
- [ ] Direct-to-LB-IP access still works (locked down later by S36 — note the follow-up)
- [ ] Cloudflare records proxied (orange cloud); SSL mode Full (strict) confirmed end-to-end

**Dependencies:** M17-S18 (applied to prod later, by S37 — not a prerequisite)

---

## Wave 3 — CI/CD Pipelines

> All workflows authenticate via `google-github-actions/auth@v2` with WIF (`permissions: id-token: write`). No `GCP_SA_KEY_*` secrets exist — if a story or doc mentions them, it is stale. Existing PR workflows (`pr-quality`, `pr-tests`, `pr-security`, `pr-e2e`, `main-sonar`) are untouched. New workflows pin third-party actions to **commit SHAs** (Dependabot keeps the pins fresh) — supply-chain parity with the rest of the plan (2026-07-08). **Workflow static checks (added 2026-07-08):** the workflows are the least-tested code in this milestone — add `actionlint` (expression typos, invalid `needs`/`outputs` references, syntax) and `zizmor` (security audit: untrusted-input injection, unpinned actions — enforces the SHA rule) over `.github/workflows/**` to `pr-quality.yml` in the first Wave 3 story that touches workflows (S24). Zero cost, covers every workflow forever.

---

### M17-S23 — GitHub environments + repository variables ✅ Done

**Agent:** `devops`
**Complexity:** S
**Docs to load:** `docs/GITHUB_WORKFLOWS_GUIDELINES.md`

**Description:**
Create **4 environments** (D10) in repo settings:

| Environment | Protection |
|---|---|
| `staging` | none (auto-deploy from `main`) |
| `production` | required reviewer: repository owner (solo — the gate is a deliberate pause + diff review before approving) |
| `staging-infrastructure` | none |
| `production-infrastructure` | required reviewer: repository owner |

Repository **variables** (non-sensitive): `GCP_PROJECT_STAGING=ikaro-staging`, `GCP_PROJECT_PROD=ikaro-prod`, `GCP_REGION=southamerica-east1`, `GAR_HOST=southamerica-east1-docker.pkg.dev`. Repository **secrets** (corrected 2026-07-22 — `docs/GITHUB_WORKFLOWS_GUIDELINES.md` § Repository Secrets vs. Variables, and this repo's live config, both confirm these are Secrets, not Variables as this line originally said; none is a bearer credential by itself since WIF trust is scoped to `repository == lmmoreira/ikaro` plus branch/environment claims, but Secrets auto-redact in logs): `WIF_PROVIDER_STAGING` / `WIF_PROVIDER_PROD` (full resource names from S08), the six SA emails from the S08 split (`TF_DEPLOYER_SA_*`, `APP_DEPLOYER_SA_*`, `TF_PLANNER_SA_*`). Also `CLOUDFLARE_API_TOKEN` (added when the edge module lands — S22 needs it for DNS/cert automation; scope extended later by S40/S41).

**Acceptance criteria:**
- [ ] 4 environments exist; production ones cannot deploy without an approval (test with a dummy workflow)
- [ ] Zero `GCP_SA_KEY*` secrets in the repository
- [ ] Variables resolve correctly from a test workflow run

**Dependencies:** M17-S08

---

### M17-S24 — Infrastructure pipeline (`infra-deploy.yml`) ✅ Done

**Agent:** `devops`
**Complexity:** M
**Docs to load:** `docs/GITHUB_WORKFLOWS_GUIDELINES.md`, vendored HashiCorp skills

**Description:**
The Terraform lifecycle the user asked for: commit to `infra/` triggers plan/apply. **After this story merges, manual `terraform apply` is forbidden** (README + this doc are the record).

**`.github/workflows/infra-deploy.yml`:**
- **On `pull_request` touching `infra/terraform/**`:** `terraform fmt -check`, `validate`, **`terraform test` per module** (mocked providers — needs no credentials, so it runs before any auth step; Wave 2 preamble rule), Checkov, then `terraform plan` for **both** envs — authenticated as the read-only **`tf-planner`** SAs (S08: PR refs cannot mint deployer credentials, by WIF binding). Post plan output to the **workflow job summary only**, with a short status comment on the PR linking to the run (revised 2026-07-08: the repo is public — full plans in PR comments would publish infra topology: resource names, CIDRs, SA emails). No apply ever on PRs. Public-repo note (2026-07-07): fork PRs are not granted `id-token: write`, so they cannot mint even planner credentials — plans run only on same-repo branches (fine for a solo repo). *(Note from M17-S19: `modules/pubsub`'s tests read the real, committed `infra/terraform/pubsub-catalog.json` via `jsondecode(file(...))` rather than a self-contained fixture — this works automatically under a normal checkout with no special CI wiring, just don't be surprised it's not fixture-only like every other module's tests.)*
- **On `push` to `main` touching `infra/terraform/**`:** job `apply-staging` (environment `staging-infrastructure`, authenticated as **`tf-deployer`** — mintable from `main` only): `terraform apply -auto-approve` for `envs/staging`. Then job `apply-prod` (environment `production-infrastructure`, `needs: apply-staging`): **wait for approval**, then apply. Neither job reuses a saved plan artifact — both replan fresh at apply time (revised, 2026-07-21 review: a saved plan file embeds every input variable's real value regardless of `sensitive`, which would have persisted `TF_VAR_cloudflare_api_token` in cleartext on this public repo; kept symmetric between staging/prod so a future sensitive variable in either env is already safe by default). The reviewer's material for the approval gate is `plan-prod`'s job summary, already posted earlier in the same push — GitHub does not start a protected-environment job's steps until after approval, so there is no way for `apply-prod`'s own log to show a plan *before* that approval happens.
- **Concurrency:** apply jobs use `concurrency: { group: staging-mutations, cancel-in-progress: false }` (prod: `production-mutations`) — the **same group names the app deploy workflow uses (S25)**, so a PR touching both `infra/**` and `apps/**` cannot run a Terraform apply and an app deploy concurrently (review finding: infra/app race). GCS state locking is the second line of defense.
- **Convention (enforced as a `/pre-pr` checklist line + workflow header comment):** do not mix `infra/terraform/**` and `apps/**` changes in one PR; when unavoidable, note in the PR that infra applies first and re-run the app deploy if it won the race.
- **Drift detection (added 2026-07-08):** a weekly `schedule:` trigger runs `terraform plan -detailed-exitcode` for both envs as **`tf-planner`** (read-only); exit code 2 (non-empty plan) turns the run red. Out-of-band drift is otherwise invisible between applies.
- **`TF_VAR_iam_admin_user` (S13 discovery):** plan/apply/drift jobs must supply this from a **repository-level GitHub Variable** (`vars.IAM_ADMIN_USER`) — **not a GitHub Secret, and not environment-scoped** (revised 2026-07-21 review: `plan-*`/`drift-*` jobs deliberately declare no `environment:`, since PR plans and drift checks must run without an approval gate, and GitHub only exposes environment-scoped values to jobs that declare that exact environment — an environment-scoped attempt resolves empty everywhere except `apply-staging`/`apply-prod`). The email is an identity, not a credential (it grants nothing by itself; Google auth + the IAM role bindings in `modules/database` are what actually gate access — settled in S13 discovery). Using a Secret here would be the wrong tool: Actions masks secret values in every log line, so a legitimate `terraform plan` diff or error message that includes `user:admin@ikaro.online` would render as `***`, hurting debuggability for zero security gain — and this exact email is already public throughout `docs/BOOTSTRAP_LOG.md`, so a repo-level Variable adds no new exposure. The value is still kept out of git (public repo); the database module's own email-format validation makes a missing/empty value fail `terraform plan` immediately (not a silent deletion of the IAM DB user).
- **`TF_VAR_brevo_smtp_login` (S16 discovery):** plan/apply/drift jobs must supply this from a **repository-level GitHub Secret** (`secrets.BREVO_SMTP_LOGIN`) — same repo-level-not-environment-scoped reasoning as `iam_admin_user` above, but a Secret rather than a Variable (revised again, 2026-07-21 review): unlike `iam_admin_user`, this value had never appeared anywhere else in the repo, and a live run confirmed GitHub prints Variable values in plaintext in the job's `env:` log block (Secrets are masked, Variables are not) — non-secret per the S16 catalog is not the same question as "acceptable to have permanently public in Actions log history" on this public repo.
- **`TF_VAR_cloudflare_api_token` (prod only, found reading `envs/prod/variables.tf` in full during implementation):** plan/apply jobs for `envs/prod` must supply this from the existing `secrets.CLOUDFLARE_API_TOKEN` GitHub Secret (created in S23) — a genuine credential, correctly a Secret not a Variable. Staging has no Cloudflare resources and needs no equivalent. The variable is already declared `sensitive = true` in Terraform, so plan/apply output redacts it automatically.
- Failure of staging apply blocks the prod job.

**Acceptance criteria:**
- [x] PR touching only `infra/**` runs plans + comment, and does NOT trigger app deploy workflows (path filters verified both directions)
- [x] `actionlint` + `zizmor` run in `pr-quality.yml` over all workflows and pass (Wave 3 preamble)
- [x] Merge auto-applies staging; prod apply visibly waits for approval
- [ ] Two rapid merges do not run concurrent applies (concurrency proven)
  - ⚠️ Not verified as of 2026-07-21 — design relies on GitHub's own concurrency-group primitive (`staging-mutations`/`production-mutations`, `cancel-in-progress: false`), never tested with two actual rapid merges.
- [x] Checkov, `terraform fmt`/`validate`/`terraform test`, `actionlint`, and `zizmor` all block merge on failure. Checkov is already a required check pre-dating this story. The other three (`Infra PR Checks Passed`, `actionlint`, `zizmor`) **must not** be added to branch protection's required status checks until *after* this PR merges and their workflows have run successfully at least once on `main` — adding a required-check context before its producing workflow exists on `main` leaves it permanently "expected, never reported" for every other open PR, forcing an admin-override merge (live incident, story-discovery/implementation session, 2026-07-21: broke an unrelated PR this way; see `feedback_required_check_merge_ordering` memory). Correct order: (1) merge this PR, (2) confirm the 3 new jobs report on a real `main`-triggered run, (3) only then `gh api PATCH .../required_status_checks` to add them — a distinct post-merge step, not part of the PR itself. **Done 2026-07-21:** all 3 confirmed running successfully on a real `main` push, then added to `required_status_checks`.
- [ ] Weekly drift plan: green on clean state; red on injected drift (test once with an out-of-band label change, then revert)
  - ⚠️ Not verified as of 2026-07-21 — mechanism proven via real scenarios instead (`workflow_dispatch`: staging clean → green; prod genuinely unapplied, 251 pending → red, exit code 2), but the specific out-of-band-label-then-revert test on an already-applied resource was not performed.

**Dependencies:** M17-S11, M17-S23

---

### M17-S25 — Staging deploy pipeline (`deploy-staging.yml`) ✅ Done

**Agent:** `devops`
**Complexity:** L
**Docs to load:** `docs/CI_CD_PIPELINE.md` (reference only — M17 §0 wins), Dockerfiles, S20

**Description:**
On every push to `main` touching `apps/**`, `packages/**`, or lockfile: build → scan → push → migrate → deploy → smoke. Trunk-based, no approval (D10).

**Stages** (workflow authenticates as **`app-deployer`** — the narrow S08 credential; deploy jobs share `concurrency: { group: staging-mutations }` with the infra pipeline, see S24):
1. **Build+scan+push (matrix, parallel):** backend, bff, web. Tags: `ikaro-backend:<sha>`, `ikaro-bff:<sha>`, `ikaro-web:<sha>` (no `-staging` suffix — **revised 2026-07-22, docs/DASHBOARD_FRONTEND_ARCHITECTURE.md**: web no longer needs any `NEXT_PUBLIC_*` Docker build `ARG`/`ENV` at all. TD29 replaced every client-bundle read of these vars with a runtime accessor fed by a root-layout Server Component that reads real `process.env` per request — build-time values are gone entirely, so web builds **once**, generically, exactly like backend/bff, and D8's original per-environment-rebuild exception no longer applies. **Still required, separately, in Terraform** — not a build-time concern: `modules/cloudrun-service`'s web composition (`envs/staging/main.tf`, `envs/prod/main.tf`) currently only sets `NODE_ENV`/`APP_ENV` in `env_vars`; add `NEXT_PUBLIC_BFF_URL`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_HOTSITE_IMAGE_BASE_URL` there per environment — the root layout's `PublicEnvScript` and `next.config.ts` (evaluated at Next.js process *startup*, not build) both need these as real Cloud Run runtime env vars). Trivy scan each image, fail on HIGH/CRITICAL, `ignore-unfixed: true` — deliberately matching the PR gate's `pr-tests.yml` config, not stricter (confirmed in story-discovery, 2026-07-22: a stricter `ignore-unfixed: false` was considered and rejected — an unfixed CVE has no available remediation, so blocking on it would leave this pipeline red indefinitely and, via S26's staging-must-be-current precondition, transitively block prod promotion too, including during an incident where the fix being shipped has nothing to do with the CVE. Unfixed-CVE visibility stays the weekly SARIF report's job, not a deploy gate's). `docs/CI_CD_PIPELINE`'s `pr-security.yml` name is stale, see its own supersession banner. Push to the shared GAR (app-deployer WIF). Use registry layer caching (`--cache-from`) to keep the pipeline under ~15 min.
2. **Migrate (environment `staging`):** `gcloud run jobs update ikaro-migrate --image …backend:<sha>` + `gcloud run jobs execute ikaro-migrate --wait`. Non-zero → pipeline stops; nothing deploys against a half-migrated schema.
3. **Deploy (sequential):** `gcloud run deploy ikaro-backend --image …:<sha>` → wait READY → bff → web. Sequential because BFF readiness checks the backend.
4. **Smoke:** `curl -f <bff-run-url>/v1/health/ready` and `<web-run-url>/api/health/ready` with retries/backoff (cold start tolerance). Failure → workflow red (rollback in staging = fix forward or re-run with previous SHA; document both in the workflow header comment).

**Acceptance criteria:**
- [ ] Merge to `main` (app change) auto-deploys staging end-to-end in <15 min
  - ⚠️ Not fully verified as of 2026-07-23 — build→scan→push, the cross-project registry push, and the `check-current` staleness guard are all proven live; `migrate→deploy→smoke` is blocked by staging's expected `bootstrap_mode` (no real Cloud SQL instance yet — M17-S27's job to activate), not a pipeline defect. Full end-to-end timing pending S27.
- [ ] Failed Trivy scan → nothing pushed; failed migration → nothing deployed (prove both with deliberate temp failures on a branch, screenshots/log links in PR)
  - ⚠️ "Failed migration → nothing deployed" proven live for real on 2026-07-23 (unplanned, not a deliberate branch test — see `docs/BOOTSTRAP_LOG.md`'s same-date entry): `Deploy backend`/`bff`/`web` and `Smoke test` all correctly skipped after the real migrate step failed. "Failed Trivy scan → nothing pushed" and a deliberate scratch-branch proof with screenshots are still outstanding.
- [ ] Image tags are SHA-based; `latest` never used
- [ ] Doc-only / `infra/`-only commits do not trigger this workflow
- [ ] A commit touching only `apps/web` still builds/deploys all three (keep it simple; per-app change detection is a documented future optimization)
- [ ] `ikaro-web:<sha>` is a single generic image with no per-environment variant (TD29 follow-through) — confirm no build step conditionally injects `NEXT_PUBLIC_*` anywhere in this workflow
- [ ] `envs/staging/main.tf`'s `cloudrun_web` module sets `NEXT_PUBLIC_BFF_URL`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_HOTSITE_IMAGE_BASE_URL` as real Cloud Run runtime env vars (not build args) — the Stage-1 TD29 follow-through above, made an explicit AC after story-discovery (2026-07-22) found it stated only in prose; also corrects that module's stale comment attributing this solely to S26
- [ ] `packages/infra-scripts/src/env-contract.ts` extended to also cover `apps/web`'s `PUBLIC_ENV_KEYS` (new array-literal extractor, `public-env-keys.ts`, mirroring `schema-keys.ts`'s AST approach) against `envs/staging/main.tf`'s `cloudrun_web` module — scoped to **staging only** for now (S26 widens to prod once it adds prod's runtime values there). The `Terraform env-var contract` CI job (added in S18, never previously required) is added to `required_status_checks` **only as a post-merge step** — merge this PR first, confirm the job reports a real clean run on `main` covering all three apps, *then* register it as required. Same ordering discipline as S24's `actionlint`/`zizmor`/`Infra PR Checks Passed` (never register a required check before its producing workflow has run clean on `main`, or every other open PR gets stuck on a check that's "expected, never reported").
- [ ] **Deferred verification (TD29's own Tests section explicitly pushes this here, not into TD29's PR):** once this pipeline produces the first real staging deploy, confirm client-side BFF calls resolve to the correct origin in an actual browser against the real production build (not `next dev`) — this is the first point a genuine `next build`/`next start` artifact exists to test against. Exercised for real in S27's validation checklist and/or S28's Playwright suite (add a check there too — cross-referenced, not duplicated).

**Dependencies:** M17-S15, S18, S20, S23; staging infra applied (the first real pass is validated by S27 — not a prerequisite)

---

### M17-S26 — Production promote pipeline (`deploy-production.yml`) ✅ Done

**Agent:** `devops`
**Complexity:** M
**Docs to load:** `docs/DEPLOYMENT_STRATEGY.md` § rollback (reference only — M17 §0 wins), S25

**Description:**
`workflow_dispatch` with input `image_sha`. Promotes the staging-validated artifacts: backend, bff, **and web** all by **exact same image** — **revised 2026-07-22, docs/DASHBOARD_FRONTEND_ARCHITECTURE.md**: web's per-environment rebuild (D8's original exception) is gone. TD29 removed every build-time `NEXT_PUBLIC_*` dependency from the client bundle, so the same `ikaro-web:<sha>` validated in staging promotes unmodified, same as backend/bff. Prod-specific values (`NEXT_PUBLIC_BFF_URL=/v1`, `BFF_UPSTREAM_URL=https://bff.ikaro.online/v1`, etc.) are supplied as **Cloud Run runtime env vars** on the prod web service (`modules/cloudrun-service`'s prod composition — see S25's note on the same Terraform gap), not baked into a separate image.

**`image_sha` is optional (added 2026-07-23, discussion during implementation):** leave it blank to promote whatever SHA staging is currently running — resolved from `ikaro-backend`'s live image tag before any other check runs. Deliberately still `workflow_dispatch`-only rather than auto-chained off `deploy-staging.yml`'s success the way `infra-deploy.yml` chains `apply-staging` into `apply-prod`: staging deploys fire on every merge to `main` (high frequency), so auto-creating a pending `production` approval on each one would flood the environment with requests nobody intends to act on, and GitHub environment protection has no auto-deny-on-timeout — those would just accumulate until manually dismissed. The blank-default removes the "go look up the SHA" step without changing when or how often the workflow runs.

**Stages:**
1. **Validate input:** resolve `<sha>` (from the input, or from staging's current image if blank); images for `<sha>` exist in GAR AND `<sha>` is an ancestor of `main` AND staging currently runs it on **all three services** (query `gcloud run services describe` in staging) — else fail with a clear message.
2. **Approval (environment `production`):** the job summary prints: SHA, `git log --oneline <prod-current-sha>..<sha>`, and the pending migration files diff. One approval covers the whole run.
3. **Migrate:** prod migrate job with `…backend:<sha>` — `--wait`, hard stop on failure.
4. **Deploy sequential** backend → bff → web; each waits READY. No separate web build step — all three deploy the exact images already validated in staging.
5. **Smoke:** `https://bff.ikaro.online/v1/health/ready`, `https://ikaro.online/api/health/ready`, plus one real public read (`GET /v1/hotsite/<seeded-slug>` — adjust to the live BFF route), **plus** a real-browser check that the served HTML/JS references `bff.ikaro.online` and contains no `run.app`/staging origin — this remains a genuine risk even with a single image, since it's now verifying the *Cloud Run runtime env var* was set correctly for prod, not a build arg. Same failure mode, different root cause to catch.
6. **Rollback procedure (workflow header + `docs/RUNBOOKS.md` section):** two paths, added during implementation (2026-07-23). Fastest: companion workflow `rollback-production.yml` (`workflow_dispatch`, per-service or `all-three`) — instant traffic-shift to the previous Cloud Run revision, same WIF auth (no local `gcloud` needed), same `production` approval gate; scoped to traffic only, no migration involvement (`migration:revert` stays a manual last resort — see below). Thorough: re-run `deploy-production.yml` with the previous SHA, which brings all three services back to the same known-good SHA together (the traffic-shift path can't guarantee that across services when used with `all-three`, since each service resolves its own previous revision independently). Migrations follow expand/contract (repo rule) so rolling back code without reverting schema is safe by construction; `migration:revert` is the documented last resort.

**Acceptance criteria:**
- [ ] Cannot run without approval; cannot promote a SHA that never reached staging
- [ ] Backend, BFF, **and web** images are byte-identical to staging's — deployed by digest (`@sha256:...`), not the mutable `:<sha>` tag (revised 2026-07-23, cross-tool review: GAR tags aren't configured immutable and staging's app-deployer can write to the shared repo, so a tag-based deploy left a TOCTOU gap across the approval wait; digest resolved in `validate-and-summarize` and pinned through to the actual `gcloud run deploy` calls closes it)
  - ⚠️ Not verified as of 2026-07-23 — digest-pinning mechanism implemented and reviewed (actionlint/zizmor clean, local logic-tested), but never proven against a real staging→prod promote. Pending S37.
- [ ] Smoke failure marks the run failed and prints the rollback one-liner
- [ ] Runtime-env smoke: served prod HTML references `bff.ikaro.online`, zero `run.app`/staging origins (prove once with a deliberately wrong Cloud Run env var on a scratch deploy or dry run — this replaces the old build-arg smoke, same risk, different mechanism)
  - ⚠️ Not verified as of 2026-07-23 — "prove once" never done; prod's `cloudrun_web` service and `edge` module don't exist yet to smoke-test against. Pending S37.
- [ ] Total promote time (post-approval) < 15 min
- [ ] `envs/prod/main.tf`'s `cloudrun_web` module sets `NEXT_PUBLIC_BFF_URL=/v1`, `BFF_UPSTREAM_URL=https://bff.ikaro.online/v1`, `NEXT_PUBLIC_SITE_URL`, and `NEXT_PUBLIC_HOTSITE_IMAGE_BASE_URL` as real Cloud Run runtime env vars.
- [ ] `packages/infra-scripts/src/env-contract.ts`'s `web` spec widened from staging-only to `ALL_ENV_ROOTS` in the same commit as the Terraform change above — the `Terraform env-var contract` CI job (already required) now also validates prod
- [ ] `image_sha` is optional on `deploy-production.yml` — a blank input resolves to whatever SHA staging is currently running (added during implementation, 2026-07-23, to remove the manual "go find the SHA" step; deliberately still `workflow_dispatch`-only, not auto-chained off every staging deploy the way `infra-deploy.yml` chains `apply-staging` into `apply-prod` — see the workflow's own header comment for why)
- [ ] `rollback-production.yml` exists: per-service (or `all-three`) instant traffic-shift to the previous Cloud Run revision, gated by the same `production` environment, no migration involvement

**Dependencies:** M17-S25 (prod infra is applied later, by S37 — not a prerequisite)

**Note (story-discovery, 2026-07-23):** "prod infra applied (S37)" does not mean story S37 itself must be Done first — that would be circular, since S37's own step 5 runs this pipeline. It means full live verification of this story's ACs (digest comparison, runtime-env smoke, <15 min timing) needs prod's `cloudrun_web` service, Cloud SQL database, and `edge` module (ALB/Cloudflare) to exist — none of which are live yet (2026-07-23: only `network`/`registry`/`iam`/`secrets`/`storage`/`pubsub`/`scheduler`/`migrate_job`/`cloudrun_backend`/`cloudrun_bff` are live in prod, per S37's own incident note). This story authors and structurally validates the workflow now — same precedent as M17-S25, which shipped `deploy-staging.yml` ahead of staging's live DB with ACs partially verified. End-to-end proof is deferred to S37.

---

## Wave 4 — Staging live

---

### M17-S27 — Staging activation: secrets, first real deploy, full validation ✅ Done

**Agent:** `devops`
**Complexity:** M
**Docs to load:** this file §1–§2, `SECRETS.md` (S16)

**Note from M17-S24 (2026-07-21):** the infra pipeline's mechanics are now live-verified for staging — `apply-staging` ran for real (as `tf-deployer`, not a human operator, for the first time ever) and completed cleanly. But that run was a no-op (`enable_database` was still `false`, 0 resources changed) — it never actually exercised *creating* anything. Step 1 below (the real `apply-staging` run that creates the database) will be the first time this pipeline creates a brand-new Cloud SQL instance and its project-level IAM bindings for real. `tf-deployer`'s permissions were extended for exactly this (`resourcemanager.projectIamAdmin`, verified against prod's plan showing the same resources as "to add" — see S08's corrected bullet and `docs/BOOTSTRAP_LOG.md`), but a plan showing the diff isn't the same as an apply actually creating it. Treat a possible new permission gap here as a real possibility, not a surprise, same as this story's own experience.

**Discovery correction (2026-07-23):** staging's `enable_database` deferral flag has been removed entirely, not flipped — once turned on for real it could never meaningfully go back to `false` (that would mean tearing down the live database the app depends on), so the count-gate no longer served a purpose. `modules/database` is now instantiated unconditionally in `envs/staging/main.tf`; Step 1 below is a plain merge-to-`main` of that Terraform change, which triggers `apply-staging` and creates the instance. Prod's identical `enable_database`/`enable_edge` flags are untouched — still gated until S37 does the same cleanup there.

**Further discovery corrections (2026-07-23, same session):** `bootstrap_mode` got the same treatment once flipped for good — staging's own wiring to it was removed entirely (hardcoded `false` at each of the 4 module call sites in `envs/staging/main.tf`), not left as a variable; prod's copy is untouched, same reasoning as above. Step 3's "empty commit or re-run" no longer applies as written: an empty commit never matches `deploy-staging.yml`'s `paths:` filter (GitHub matches on changed files, and a truly empty commit changes none), and `gh run rerun` on a past run permanently fails the workflow's own `check-current` staleness guard once `main` moves past that run's original commit — `workflow_dispatch` was added to the workflow specifically to solve this (see `docs/CI_TRAPS.md`'s "CI workflow configuration traps" for both gotchas in full). Two more real defects surfaced only by this story's first genuine attempt at Step 3: Cloud SQL's `ssl_mode=ENCRYPTED_ONLY` was initially handled with an unverified TLS configuration, then resolved by the shipped `@google-cloud/cloud-sql-connector` adapter (`apps/backend/src/shared/infrastructure/database/cloud-sql-connector.adapter.ts`); and `NEXT_PUBLIC_BFF_URL` was missing the `/v1` prefix BFF's global route prefix requires, in both env roots — breaking every web→BFF call including web's own `/api/health/ready` (see `docs/BFF_ARCHITECTURE.md` § Web → BFF Transport Layer).

**Description:**
Turn staging from placeholder to a working environment. This is a runbook + checklist story; its PR carries only doc updates.

**Steps:**
1. **Merge staging's `enable_database` removal + apply** (instance creation deferred from S13 — the ~$9/mo charge starts here; see the discovery correction above for why this is a merge, not a tfvars flip), then verify the deferred S13 AC: instance private-IP only + SSL enforced ✅, `cloud-sql-proxy --auto-iam-authn` login from the dev machine — direct dev-machine access remains blocked (⚠️ see `infra/terraform/modules/relay-vm/README.md`, no VPN/bastion exists to reach the private IP), **superseded and resolved via the IAP-reachable relay VM** (TD32, ✅ Done, validated via PRs #259–#261, 2026-07-25 — same mechanism used for tenant provisioning below), backup configuration confirmed live via `gcloud sql instances describe` (2026-07-27: `backupConfiguration.enabled=true`, `retainedBackups=7`, `startTime=02:00`, matching Terraform's declared spec; `pointInTimeRecoveryEnabled=false` is correct — PITR is prod-only by design). Populate staging secret values (`gcloud secrets versions add`): jwt-secret (`openssl rand -hex 64`), internal-api-key, platform-admin-key, hotsite-revalidate-secret, OAuth pair (S10), Brevo SMTP key. **Create both DB users + passwords out-of-band per the S13/S20 snippets** (`gcloud sql users create` for `ikaro` (app, DML-only) and `ikaro_migrator` (migrate job, DDL) + their `db-password`/`db-migrator-password` secret versions — never via Terraform, §2; grant the migrator role's `CREATE ON DATABASE`/`CREATE ON SCHEMA public` per `docker/init-db.sh`'s pattern). Record rotation dates in `SECRETS.md`.
2. Remove staging's `bootstrap_mode` wiring entirely (S18; see the discovery note above — hardcoded `false` at each call site, not a flipped variable) via the infra pipeline; set staging env vars: `APP_ENV=staging` (which is what makes `ENABLE_DEV_AUTH=true` legal — S06), `ENABLE_DEV_AUTH=true`, `EMAIL_ADAPTER=brevo`, `LOG_LEVEL=DEBUG`.
   **Staging data rule (compensating control, 2026-07-07):** `ENABLE_DEV_AUTH=true` on a public `*.run.app` URL is an authentication bypass for anyone who discovers the URL. Accepted **only** under this rule: staging holds synthetic/test data exclusively — never real customer data, never a copy of prod. Record the rule in `docs/RUNBOOKS.md` (staging section) as part of this story.
3. Trigger `deploy-staging.yml` via `workflow_dispatch` (added this story — see the discovery note above; neither an empty commit nor `gh run rerun` reliably works) → first real images deploy.
4. **Validation checklist (all deferred items from Wave 2 land here):**
   - [x] 3 services READY with real images; probes green (2026-07-27, confirmed via browser navigation)
   - [x] Backend unreachable from internet; reachable from BFF (S18 check) (2026-07-27, confirmed via relay)
   - [x] Migrations applied (S20 check); tables present via `cloud-sql-proxy` + psql (2026-07-27, confirmed)
     - S20 already applied `ikaro-migrate@` SA + `db-migrator-password` secret container + the Job definition to staging (2026-07-20) — this step is populating the secret's real value (Step 1) and running `gcloud run jobs execute ikaro-migrate --wait` against the now-real database, not provisioning anything new.
   - [x] Google login works on the staging web URL (test user from S10) (2026-07-27, confirmed)
   - [x] Guest booking flow end-to-end on the staging hotsite (creates booking, email lands via Brevo) (2026-07-27, confirmed end-to-end incl. Brevo delivery)
   - [x] Pub/Sub push observed: `BookingRequested` handled, notification sent, no DLQ messages (S19 check) (2026-07-27, confirmed via outbox/inbox)
   - [x] `gcloud scheduler jobs run` → cron push hits backend (S21 check) (2026-07-27, confirmed via outbox/inbox)
   - [x] Signed-URL photo upload works from the browser (S14 CORS check) (2026-07-27, confirmed — upload/delete of photos in buckets)
   - [ ] Tenant provisioning via the IAP-reachable relay VM and bundled `/usr/local/bin/provision-tenant.sh`; a staging tenant was provisioned through the relay on 2026-07-27, but the new automatic self-fetch of both Secret Manager values still needs live verification.
   - [x] **Client-IP position in staging's X-Forwarded-For header verified (M17-S30 PR #167 review, 2026-07-19):** the BFF's `getClientIp()` (`apps/bff/src/shared/http/client-ip.ts`) assumes the rightmost XFF hop is the real client IP for staging's no-LB, direct-`*.run.app` path — unverified at the time S30 shipped (nothing was deployed to test against; GCP's docs describe GFE-fronted paths appending more than one hop in some configurations, so "rightmost" was not a confirmed fact). Make a real request from a known IP, log/inspect the actual `X-Forwarded-For` header Cloud Run delivers, and fix the code + its comment with a citation to the verified behavior if the assumption is wrong.
     **Instrumented (2026-07-27):** `AppThrottlerGuard.getTracker()` now debug-logs the raw `X-Forwarded-For` header + resolved IP, permanently (cheap to keep for future re-verification; the guard's own env check was later dropped too — `AppLogger`'s `LOG_LEVEL` already filters it in production).
     **Verified and found broken (2026-07-27):** a real staging request from a known IP (`179.118.166.67`) showed `x-forwarded-for="34.34.231.138" resolved="34.34.231.138"` — a Google Cloud–owned address, not the requester's IP. Root cause isn't hop-selection: the same-origin `/v1` gateway (`apps/web/app/v1/[...path]/route.ts`) makes BFF see only `ikaro-web`'s own egress IP for all real traffic, in both staging and prod. This is a bigger architectural gap than this checklist item anticipated — filed as `plan/M17-CLOUD-DEPLOY.md` with the full proposed fix (BFF ingress lockdown + IAM auth from web, mirroring the existing backend↔BFF pattern).
     **Closed (2026-08-01, TD38 Story A):** the original rightmost-XFF assumption was never fixed as such — it was replaced entirely. BFF now trusts a `X-Real-Client-Ip` header that `ikaro-web` resolves on the genuinely trustworthy browser→web hop and forwards, once BFF's ingress only accepts calls from `ikaro-web`. Re-verified live in staging post-fix: a real browser request logged `x-real-client-ip="177.76.129.80" resolved="177.76.129.80"`, a real ISP address. The checklist's underlying goal (staging resolves the real client IP correctly) is now met, via TD38's mechanism instead of the originally-assumed one.
5. Document every gap found as a follow-up issue — do not hotfix silently.

**Acceptance criteria:** the checklist above, fully checked, committed to this story’s section (edit this file via doc-gate).

**Dependencies:** Waves 2–3 complete (except S22/S26 which are prod-only); TD30 Story 1 (prod's registry/IAM/secrets containers applied — Step 3's first real deploy needs the shared Artifact Registry, D8, which otherwise only exists via S37's atomic apply; shipped as commit `2ac54755da`, PR #188 — the TD30 file has since been removed)

---

### M17-S28 — Playwright E2E against staging ❌ Cut

**Cut 2026-08-08, via story-discovery.** Investigated whether to port the golden-path Playwright suite to run against staging (absorbing TD38 Story C's gateway-routing redesign). Found, with evidence, that the two failure classes this would address are already covered elsewhere:
- **Product/UI logic** — already covered by `pr-tests.yml`'s `e2e` job (docker-compose, every PR, fresh seeded data).
- **Deploy/infra-wiring bugs** (IAM auth chain, `/v1` gateway routing, secret propagation, real DB connectivity) — already covered by `deploy-staging.yml`'s `smoke` job, which routes through the real public gateway and chains through BFF → backend → a real TypeORM DB ping, exercising the IAM token + `X-Web-Internal-Key` handshake end to end. Confirmed by reading the job and both `/health/ready` controllers, not assumed.
- Per TD38 Story C's own retrospective, every real staging bug found to date (`X-Web-Internal-Key` newline mismatch, IAM apply-ordering, a blocked smoke-test URL) was in this second category — none needed a browser.

**Known, accepted gaps (not closed by this cut, tracked here so they aren't silently lost):**
1. Real Google OAuth login handshake has no automated coverage (pre-existing since M115-S02's Dev Login decision — a full Playwright port wouldn't have closed this either, since its auth journeys would still use Dev Login).
2. Environment-only behavioral differences a health-check-shaped smoke test wouldn't catch (real Cloud SQL config/version quirks, Cloud Run cold-start latency, Cloudflare edge-caching behavior, prod-build-only differences) are unconfirmed — no real bug in this category has been observed. Revisit only if one actually surfaces; building the full suite now to guard against a speculative gap repeats the "unconfirmed hypothesis treated as justification" mistake called out elsewhere in this doc (see the M17-S34 Cloud Trace quota bullet in CLAUDE.md).

**TD38 Story C** is closed as absorbed-then-cut by this decision — no further action needed there.

**Superseded scope (for traceability):** the original story description, dependencies, and acceptance criteria are preserved in git history (see this commit) rather than kept inline.

---

## Wave 5 — Hardening + Observability

---

### M17-S29 — Tenant isolation integration suite (all contexts) ❌ Cut

**Story-discovery closure (2026-07-20):** cut before implementation — a coverage audit found the story's entire premise already satisfied by the existing test suite, with nothing left to build.

- **The 7 target scenarios are already covered**, per context, by existing `.integration.spec.ts` files with explicit `"tenant isolation: ..."`-named cases — in most contexts far exceeding the story's one-test-per-area ask (e.g. `booking.controller.integration.spec.ts` alone has ~10 such cases across get/cancel/approve/reschedule/complete/submit-info/list). Service PATCH/activate/DELETE, staff GET (single + list), loyalty list-scoping, schedule-closure DELETE, and the storage-path check (both upload-path scoping and read-signed-URL cross-tenant rejection, plus a real-GCS-backed variant) all have direct existing coverage. Platform settings PATCH has no target-tenant param at all — it always writes to the caller's own `RequestContext.tenantId`, so cross-tenant contamination isn't a reachable code path to begin with.
- **"Any failure = critical security bug" adds nothing on top of existing CI.** Per CLAUDE.md §7, "all tests" is already an unconditional blocking CI gate with no severity tiers — a failing isolation test already blocks merge exactly like any other failing test today. There is no lower tier to elevate a dedicated suite's failures into.
- **A broader integration/flow-coverage audit (not just isolation) found no gap worth filling either.** Named `"Story: ..."` cross-context flow tests already validate real business scenarios end-to-end through `RoutingInMemoryEventBus` — `booking-full-workflow.handler.integration.spec.ts` (the full booking state machine as one continuous story, all 11 notification types), `booking-completed.handler.integration.spec.ts` (completion + loyalty discount, idempotent replay), `tenant-provisioned.handler.integration.spec.ts` (provisioning → first staff row), `outbox-full-topology.integration.spec.ts` (real outbox table + relay, not just the in-memory double). Every domain event with a real consumer has a corresponding integration/flow test.
- Original scope (for reference — preserved from old M16-S04): a dedicated `pnpm test:isolation` suite (Testcontainers Postgres + Pub/Sub emulator) asserting Tenant A data is invisible to a Tenant B caller across booking, service, staff, loyalty, schedule closures, platform settings, and storage.

No code changes result from this closure — the suite was never started (verified via `git branch -a` and clean working tree before this decision).

---

### M17-S31 — Error catalog audit (RFC 9457) ✅ Done

**Agent:** `backend-ts` + `bff-ts`
**Complexity:** M
**Docs to load:** `docs/ERROR_CATALOG.md`

**Description:**
Old M16-S08 is **largely already implemented** (`packages/nestjs-http/src/problem-detail.ts` + `packages/types/src/errors.dto.ts` on the backend side, `apps/bff/src/shared/http/problem-detail.ts` on the BFF side, per-context mappers, zod pipe). This story is an audit, not a build: sweep every non-2xx path in backend + BFF and close gaps.

**Story-discovery correction (2026-07-20):** the original checklist below cited two design points TD23 already superseded — `type` as a URI scheme and pt-BR `detail`. Both are corrected here rather than implemented, since implementing them as originally written would revert a deliberate, already-shipped decision (`docs/ENGINEERING_RULES_SHARED.md` § Exception handling & i18n pattern).

**Audit checklist:**
- Every 4xx/5xx: `Content-Type: application/problem+json` — **currently missing everywhere** (`BaseErrorFilter` uses `res.json()`, which sends plain `application/json`); real gap, fix it
- `type` stays `'about:blank'` on every response (TD23-shipped design, not a URI scheme) — **not a gap**, no change needed
- `detail` stays backend-internal/debug text only, in whatever language it's written in, **never localized and never rendered to a user** — code-driven i18n via `resolveErrorMessage()`/`code` already covers user-facing messages; the original "pt-BR `detail`" requirement is dropped
- `correlationId` present in **both** the `X-Correlation-ID` header and the JSON body's `correlationId` field, generated in **Express middleware** (not an Interceptor) in both apps — root-cause fix: `CorrelationInterceptor` (BFF) and `RequestInterceptor` (backend) currently generate/attach it inside a global `Interceptor`, which NestJS's pipeline runs *after* all global Guards. The BFF registers five global guards ahead of it (`AppThrottlerGuard`, `JwtAuthGuard`, `TenantGuard`, `RolesGuard`, `ActiveStaffGuard`) — every 401/403/429 a guard rejects today ships with **no correlation ID at all**, in header or body. Move generation to middleware (runs before Guards) so it's populated unconditionally; `BaseErrorFilter` reads it off the request and attaches it to both the header and the body.
- Validation 400s include `violations[]` per catalog
- Unhandled exceptions → generic 500, **no stack traces when `NODE_ENV=production`** (spec proves it)
- BFF error passthrough: backend Problem Details survive the BFF unmangled; BFF-originated errors (auth, throttle) use the same shape
- Every VO/domain error class has `Object.setPrototypeOf` (repo-known silent-500 trap) — grep-verify
- Update `docs/ERROR_CATALOG.md` where the implemented catalog diverges (doc-gate applies)

**Acceptance criteria:**
- [ ] Audit table (route group → verdict) attached to the PR description
- [ ] All gaps fixed with specs in the same PR
- [ ] Production-mode 500 spec exists in both apps
- [ ] `correlationId` present on responses from a guard-rejected request (401/403/429), not just controller/use-case-thrown errors — regression-tested with at least one guard-rejection spec per app

**Dependencies:** none

---

### M17-S33 — OpenTelemetry SDK bootstrap (traces, OTLP-only) ✅ Done

**Agent:** `backend-ts` + `bff-ts`
**Complexity:** M
**Docs to load:** `docs/OBSERVABILITY_STRATEGY.md` § Traces

**Description:**
Old M14-S01 preserved with the anti-lock-in rule: **only OTLP exporters in code** (D9). `src/tracing.ts` in backend and BFF, imported first in `main.ts`: `NodeSDK` + `getNodeAutoInstrumentations` (http, express/nest, pg/typeorm) + `OTLPTraceExporter` to `OTEL_EXPORTER_OTLP_ENDPOINT` (default `http://localhost:4318` — the sidecar; unset/disabled in local dev unless `pnpm obs` profile used). Sampling: `ParentBasedTraceIdRatio` from `OTEL_TRACES_SAMPLER_ARG` (staging 1.0, prod 0.1). Span enrichment: `tenant.id`, `correlation.id` attributes from `RequestContext` (interceptor). Exclude `/health/*` and `/pubsub/push` heartbeat noise via instrumentation ignore rules. Wire S05’s trace-correlation log fields (they activate automatically once spans exist). Manual business spans (old M14-S02) are explicitly **deferred** — auto-instrumentation covers HTTP+DB+outbound; revisit when debugging demands it. **TD24-S05 cross-reference (2026-07-14):** the outbox/inbox relay (`OutboxRelayService`) already logs `tenant.id`/`correlation.id` as structured fields for its sweep/GC operations — same "activates automatically once spans exist" pattern as every other log line here; no relay code change needed when this story lands. **TD23-S18 cross-reference (2026-07-14):** `error.code` is already attached to every non-2xx structured log line (backend + BFF, via `AppLogger`) — same "activates automatically once spans exist" pattern; this story should also attach `error.code` as a span attribute on the request span when it lands (TD23-S18's original ask, deferred here since no spans existed yet).

**Acceptance criteria:**
- [ ] With a local collector (`docker run otel/opentelemetry-collector` debug exporter), one HTTP request produces: server span → typeorm client spans, with `tenant.id` attribute
- [ ] Zero vendor packages (`@google-cloud/opentelemetry-*` forbidden) — lint/grep check documented
- [ ] Health endpoints produce no spans
- [ ] Startup without a reachable collector degrades gracefully (no crash, warn once)
- [ ] `OTEL_SDK_DISABLED=true` fully disables (used in unit tests/CI)

**Dependencies:** M17-S05

---

### M17-S34 — OTel Collector sidecar (the vendor boundary) ✅ Done

**Agent:** `devops`
**Complexity:** M
**Docs to load:** D9, S18 module, S33

**Description:**
The collector is where GCP appears — and the only place. Build a pinned image `infra/docker/otel-collector/` (FROM `otel/opentelemetry-collector-contrib@sha256:<pinned digest>` — digest-only, no tag, matching the app Dockerfiles' own convention; config baked in). **Validate the config at build time (added 2026-07-08):** run the collector's built-in `validate` subcommand against `config.yaml` in the image-build step — a YAML/pipeline typo becomes a build failure instead of a sidecar crash-loop discovered in staging. Config (`config.yaml`, versioned):
- receivers: `otlp` (http 4318, grpc 4317, localhost only)
- processors: `memory_limiter`, `batch`, `resource_detection` (gcp) — not `resourcedetection`, which the real collector binary logs as a deprecated alias (confirmed empirically, 2026-08-04)
- exporters: `googlecloud` (traces). Metrics pipeline stub commented for future `googlemanagedprometheus`.
- A commented **alternate exporter block** (`otlp` → self-hosted Tempo/other vendor) with the note: *swapping vendors = edit this file + rebuild via the dedicated workflow below — the next backend/BFF deploy picks it up automatically. No app change, no Terraform change.*

**Build/deploy design (settled 2026-08-04, after discovery review):** the collector rebuilds far less often than backend/BFF (only on real config/Dockerfile changes) but must ride along on *every* backend/BFF deploy as a sidecar — so build and deploy are deliberately two separate pipelines, joined through GAR itself rather than any hand-maintained "current version" pointer:
- **Build** — a dedicated workflow (`.github/workflows/build-otel-collector.yml`), triggered on `infra/docker/otel-collector/**` changes. Split into a `build-and-scan` job (runs on **both** `pull_request` and `push` — build, `validate`, Trivy scan, no push) and a `push` job (runs only on `push` to `main`, cache-hit rebuild of the already-scanned image, pushes `:latest` + the commit SHA to the same single GAR repo, D8). The `pull_request` trigger was added after the first review pass (cross-tool finding, PR #318, 2026-08-04): a push-only workflow meant a broken Dockerfile/config could pass every PR check and only fail post-merge — the exact gap `pr-tests.yml`'s own Trivy job already closes for backend/bff/web.
- **Deploy** — stays where backend/BFF already deploy (`deploy-staging.yml`/`deploy-production.yml`'s existing `gcloud run deploy ikaro-backend`/`ikaro-bff` steps, previously single-container). These become multi-container deploys (`--container=app --image=... --container=otel-collector --image=...`), resolving `ikaro-otel-collector:latest` to a concrete digest via `gcloud artifacts docker images describe ... --format='value(image_summary.digest)'` **immediately before** each deploy. The live revision is always pinned to that resolved digest — `:latest` is only a GAR-side lookup convenience, never what's actually deployed. This mirrors how backend/BFF/web already work today: `var.image` has no Terraform default and is permanently excluded from `lifecycle.ignore_changes`-tracked drift (`modules/cloudrun-service/main.tf:164-169`) because the pipeline, not Terraform, owns "what's currently live" — the collector's `:latest`-resolved-to-digest lookup is the same pattern adapted for an independently-cadenced image. **Rejected alternatives:** (a) a GitHub Actions repo variable written by the build workflow — needs a new token/PAT scope beyond what `GITHUB_TOKEN` grants for repo variables, and the value would live outside git, invisible in diffs; (b) a manually-bumped tag line in the deploy workflow — requires a human to remember an unrelated second edit every time the collector changes, with no CI signal if they forget, silently redeploying a stale collector indefinitely. Both rejected in favor of resolving from GAR fresh on every deploy — nothing to keep in sync because there's nothing to hand-maintain.
- Terraform: activate the sidecar in the S18 module (`modules/cloudrun-service`) for backend + BFF only — **web is unaffected, no sidecar, no OTel wiring** (D9/S33 already scope OTel to backend+BFF). Extend the `sidecar_containers` variable (`variables.tf:173-`) and its `dynamic "containers"` block (`main.tf`) to accept the sidecar's `name`/`image`/`cpu`/`memory`. `envs/staging/main.tf` and `envs/prod/main.tf` pass `sidecar_containers = [{ name = "otel-collector", image = <bootstrap/placeholder>, cpu = "0.1", memory = "128Mi" }]` on the `cloudrun_backend`/`cloudrun_bff` module calls. Add the sidecar's `image` field to `main.tf`'s existing `lifecycle.ignore_changes` block alongside `template[0].containers[0].image` — like the app container, the collector's live image is pipeline-owned post-deploy, not Terraform-tracked, so Terraform must not revert it on a later `apply`.
- **No container-dependency/startup_probe wiring between the app container and the sidecar** (corrected 2026-08-04, cross-tool PR review finding on PR #318, confirmed via a `docker-compose depends_on: condition: service_healthy` reproduction — the collector container exiting caused Compose to report `dependency otel-collector failed to start` and the dependent container never even attempted to start). An earlier version of this design gave the app container `depends_on = [sidecar names]` gated by a `startup_probe` on the collector's `health_check` extension, intended to avoid dropping early spans during cold start. That directly contradicts this story's own "app boots even if collector crashes" acceptance criterion: Cloud Run will not start a container until every container it `depends_on` passes its own startup probe, so a crash-looping or misconfigured collector would have permanently blocked the app from booting — a strictly worse failure mode than a few unbuffered spans during a cold start, which S33's OTLP exporter already tolerates gracefully (no crash, warn once) without any Cloud Run-level ordering guarantee. Sidecar and app containers start independently.
- Add the base image to Dependabot (`docker` ecosystem, `directory: /infra/docker/otel-collector`) so the pin receives update PRs (2026-07-08).
Runtime SA already has `cloudtrace.agent` (S17) — no new IAM needed.

**Acceptance criteria:**
- [x] Staging: a real request appears as a trace in Cloud Trace with `tenant.id` attribute, and its log lines link to it (S05 correlation) in Logs Explorer — verified 2026-08-05 against live staging data (PR #322 fixed the Dockerfile CMD gap that had silently prevented the SDK from ever starting): real traces confirmed in Cloud Trace, and log entries confirmed carrying the correct top-level `trace`/`spanId` LogEntry fields (`gcp-log-vendor-formatter.ts`'s `logging.googleapis.com/trace`/`spanId`), e.g. `trace: projects/ikaro-staging/traces/63bfba2d905bb28c994207cca02cea26`
- [x] Collector memory-bounded; app boots even if collector crashes (graceful degradation from S33) — no `depends_on`/`startup_probe` gates the app container on the sidecar (see design note above); proven via a docker-compose reproduction, not just asserted
- [x] Prod sampling at 10% (env-controlled) — cost note recorded; `OTEL_TRACES_SAMPLER_ARG = "0.1"` added to prod backend + BFF (found missing entirely during implementation — the schema's 1.0 default had no Terraform override anywhere, staging or prod)
- [x] Dedicated `infra/docker/otel-collector/**`-triggered workflow builds, validates, and pushes `:latest` (+ commit SHA) to GAR on push to `main`, and also builds/validates/scans (no push) on every PR touching this directory — decoupled from `deploy-staging.yml`'s own `apps/**`-scoped trigger
- [x] Backend + BFF `gcloud run deploy` steps resolve `ikaro-otel-collector:latest` to a concrete digest immediately before deploying, so the live sidecar is always digest-pinned, never on a floating tag
- [x] `sidecar_containers`' `image` field is added to the S18 module's `lifecycle.ignore_changes` — a `terraform apply` never reverts the live collector digest
- [x] Collector config/exporter change → rebuild via the dedicated workflow → next backend/BFF deploy picks it up automatically, no manual Terraform edit and no manual `terraform apply` needed; documented in `infra/docker/otel-collector/README.md`
- [x] Config `validate` runs in the image build; a deliberately broken config fails the build (prove once) — proven via a real `docker build` with a config referencing an undefined processor, exit code 1
- [x] `.github/dependabot.yml` gains a `docker` ecosystem entry for `/infra/docker/otel-collector`
- [x] web has no sidecar container and no OTel wiring — confirmed its deploy step stays single-container in both `deploy-staging.yml` and `deploy-production.yml`

**Post-launch incident history (2026-08-05 to 2026-08-06):** the `processors:` list above (`memory_limiter`, `batch`, `resource_detection`) was the original design, but `batch` (plus the exporter's `sending_queue`) was removed the day after this story shipped over a real CPU-throttling timer-starvation finding, then reintroduced the next day once that finding turned out to be measured under unrepresentative (sampler-bug-suppressed) traffic, and a different, still-not-fully-understood failure mode appeared under real traffic instead. Today's config matches this story's original description again, but arriving there took a real investigation with a genuine methodology mistake along the way (a root-cause theory shipped as fact before being checked against actual evidence, then corrected via cross-tool review). None of this affects this story's own acceptance criteria — full incident: `docs/ENGINEERING_RULES_INFRA.md` § Cloud Run CPU throttling, `infra/docker/otel-collector/README.md`.

**Dependencies:** M17-S18, M17-S33

---

### M17-S35 — Dashboards, alerts & uptime checks as code (core infra) ✅ Done

**Agent:** `devops`
**Complexity:** M
**Docs to load:** `docs/OBSERVABILITY_STRATEGY.md` § Dashboards, alerts and uptime checks (use Cloud Run built-in metrics)

**Narrowed 2026-08-08, via story-discovery.** Originally bundled business-counter log metrics and an OTel-metrics decision into this story; both split out (see M17-S54/M17-S55 below) once discovery found the business counters' premise didn't hold (the use cases it assumed already logged start/completion don't) and the OTel-metrics work is a separate, careful initiative in its own right. This story now covers only infra-level signals that already exist — Cloud Run built-ins, Cloud SQL metrics, Pub/Sub DLQ depth, and the outbox relay's already-confirmed structured logs — no new application code required.

**Description:**
`modules/monitoring` (both envs; alert thresholds via variables):
- **Uptime checks:** prod — `https://bff.ikaro.online/v1/health/ready`, `https://ikaro.online/api/health/live`; staging — `run.app` equivalents, relaxed. **Interval: 5 minutes** (documented rationale, decided 2026-08-08: at this project's traffic volume the cost delta vs. a 1-minute interval is effectively $0 either way — both stay inside GCP's free tier — so the real tradeoff is detection latency vs. check volume/log noise; 5 minutes still comfortably beats Cloud Run's idle-to-scale-down window, so cold-start masking for real users is unaffected). FinOps note (2026-07-07, reconfirmed 2026-08-08): uptime checks keep prod BFF/web permanently warm — scale-to-zero effectively stops applying to them — but under Cloud Run's request-based billing this costs only the compute for the health-check requests themselves, not a full idle instance; back-of-envelope math puts the delta at under $1/month either way, comfortably inside the free tier (2,000,000 requests, 180,000 vCPU-s, 360,000 GiB-s/month). The §1 cost model's Cloud Run line already absorbs it.
- **Prod sequencing:** prod's `enable_edge` flag stays gated `false` until S37's atomic apply (per S22's own established pattern for the same not-yet-live-edge problem) — write prod's uptime-check Terraform in this story, but its "verify green" acceptance criterion is deferred to post-S37, not required here.
- **Alert policies:** uptime failure; Cloud Run 5xx rate > 5% over 5m (per service); p99 latency > 2s over 10m; Cloud SQL disk > 80% & CPU > 80%; **any DLQ topic with undelivered messages > 0 for 10m** (per-DLQ — source topic names from S19's `infra/terraform/pubsub-catalog.json`, the existing single source of truth, not a second hardcoded list — this is the "events are silently dying" alarm); Cloud Run instance count stuck at max; **outbox-backlog age > 3 sweep intervals** (TD24-S05 cross-reference: `OutboxRelayService` already logs `unpublishedCount`/`oldestUnpublishedAgeSeconds`/`failureCount` structured fields — confirmed real, no code prerequisite — same "events are backing up" category as the DLQ-depth alarm above). Notification channel: email (admin address); structure so a Slack webhook channel can be added later.
- **Dashboard:** one per env (JSON in Terraform): request rate/latency/5xx per service, instance counts, SQL connections/CPU, Pub/Sub oldest-unacked-age, DLQ depths.
- Log-based metric: count of `severity=ERROR` per service, alerted at a burst threshold.
- **OTel SDK metrics stay fully disabled — this story doesn't need them (2026-08-05, M17-S34 follow-up finding; reconfirmed 2026-08-08 during the S35 split):** `packages/observability/src/otel-tracing.ts`'s `bootstrapTracing()` passes `metricReaders: []` explicitly to `NodeSDK`. Without it, `@opentelemetry/sdk-node` falls back to a default OTLP `PeriodicExportingMetricReader` (since `OTEL_METRICS_EXPORTER` was never set to `none`), which every instance was silently running against a collector with no `metrics:` pipeline configured — a genuine 404 (`OTLPExporterError: Not Found`) logged as an ERROR every export cycle, forever, in both services/envs, found live via Cloud Logging. Since this story's design (Cloud Run built-ins + log-based metrics) is explicitly "zero app code," the OTel SDK metrics path is not needed here — `metricReaders: []` is this story's correct steady state. **M17-S55 (split out 2026-08-08, implemented 2026-08-12) owns re-enabling it, if/when a real need for request-level native metrics (percentile histograms, per-route throughput) justifies the build.** S17's IAM table already grants both `ikaro-backend@`/`ikaro-bff@` runtime SAs `roles/monitoring.metricWriter` — the permission prerequisite for that future path is already satisfied, unused, not something S55 needs to add. **This story's own steady state (`metricReaders: []`) is historical as of M17-S55 — see that story's section below for the current state.**
- **Collector export-failure monitoring — a concrete, ready-to-add item for this story's alert catalog (2026-08-06, M17-S34 follow-up):** the collector's `googlecloud` exporter can silently drop a batch of spans on a timeout, logged as `"Exporting failed. Dropping data."` with a `dropped_items` count (`internal/queue_sender.go`, `otelcol-contrib` structured log). Confirmed live and low-frequency (2 events / 363 requests / ~2h observation, ~0.78% of spans, no complete traces lost — see `infra/docker/otel-collector/README.md`), but currently only "documented, accepted, not actively monitored." A log-based alert on this exact line (same category and construction as the DLQ-depth and outbox-backlog-age alarms above) would turn it into something actually watched, catching if the rate ever changes from its current low baseline.

**Acceptance criteria:**
- [x] Kill staging backend (scale a bad revision) → uptime/5xx alerts fire to email within policy windows — **live-verified 2026-08-09**, not via a staged bad revision but via a real, larger outage (staging Cloud SQL instance stopped directly): uptime-failure, error-burst, p99-latency (×3), and 5xx-rate (×3) alert emails all arrived for real, observed values, confirming both the uptime/5xx alert paths and the error-burst/p99 paths in the same pass
- [x] Publish a poison message → DLQ alert fires (test via a temp subscription with maxAttempts=1) — **live-verified 2026-08-09**, though organically: the same outage above produced real failed message deliveries, the DLQ alert ("Unacked messages is above threshold of 0") fired for real, and the backlog was drained afterward via `gcloud pubsub subscriptions pull ... --auto-ack`
- [x] Dashboards render with live data in staging; prod dashboard Terraform applied but "live data" verification deferred to post-S37
- [x] All thresholds are variables with documented rationale (including the 5-min uptime-check interval above)
- [x] `docs/OBSERVABILITY_STRATEGY.md`'s "M17-S35 not yet implemented" banners flipped to reflect what shipped (stale-reference sweep, per Definition of Done)

**Dependencies:** M17-S19, M17-S27

---

### M17-S54 — Business/audit log-based counters ✅ Done

**Agent:** `backend-ts` + `bff-ts` + `devops`
> Agent scope: `backend-ts` = new logger calls in booking/notification use cases; `bff-ts` = new logger calls in the auth login flow; `devops` = Terraform log-based metrics.
**Complexity:** S
**Docs to load:** `docs/OBSERVABILITY_STRATEGY.md` § Dashboards, alerts and uptime checks, `docs/OBSERVABILITY_STRATEGY.md` § Logs (gauge vs. event logging — corrected 2026-08-12 via story-discovery: this content lives in this file, not the former `ENGINEERING_RULES.md`, which had no such section)

**Split out of M17-S35, 2026-08-08, via story-discovery.** The original S35 description assumed "use cases already log start/completion with structured fields (S05)" for bookings requested/approved/completed. Checked directly during discovery: `request-booking.use-case.ts`, `approve-booking.use-case.ts`, and `complete-booking.use-case.ts` have **zero** logger calls today. "Failed notifications" data exists (`NotificationLog` aggregate, DB-persisted) but not as a log line either. This story adds the missing log lines first, then the log-based counters/dashboard panels that consume them — a code story, not a pure-Terraform one, which is why it's split from S35.

**Description:**
1. Add structured `AppLogger` log lines (carrying `tenant.id`/`correlation.id` per CLAUDE.md §2 invariant 8) at the point of the relevant domain event/use-case completion for:
   - Booking requested (`request-booking.use-case.ts`) — info-level
   - Booking approved (`approve-booking.use-case.ts`) — info-level
   - Booking completed (`complete-booking.use-case.ts`) — info-level
   - Notification failed — `base-notification.use-case.ts`'s `saveFailedLog()`, the one place `NotificationLog.markFailed()` is recorded today — **warn-level** (`logger.warn`, not `.log`), matching a failure signal rather than a routine lifecycle event (CodeRabbit finding, 2026-08-12: this section's original wording said "info-level" for every item, which was wrong for this one)
   - **New (2026-08-08), file-scoped 2026-08-12 via story-discovery, relocated 2026-08-12 (post-implementation review) — both login log lines live in the BFF, not one in the backend:**
     - **Customer login:** `handleTenantLogin()` in `apps/bff/src/features/auth/auth-controller-flow.service.ts` (BFF) — **not** `find-or-create-customer.use-case.ts` (backend), the original placement. Reasoning for the move: `FindOrCreateCustomerUseCase` is a generic, reusable "find or create" primitive (name and shape say nothing about login) — today it happens to be invoked only from the login path, but tagging every one of its invocations "Customer login" would silently mislabel a future non-login caller (an admin-provisioned customer, a webhook sync, a CSV import) the moment one gets added. The BFF's `handleTenantLogin()` is where the actual login business event is decided, symmetric with `handleStaffLogin()` below — same reasoning CLAUDE.md already applies to keeping business-event semantics at the orchestration layer, not a generic backend primitive. `tenantId`/`customerId` come from `handleTenantLogin()`'s own `tenantInfo`/`FindOrCreateCustomerResponse`, no extra plumbing needed.
     - **Staff login:** `handleStaffLogin()` in `apps/bff/src/features/auth/auth-controller-flow.service.ts` (BFF) — staff-login success (JWT issuance + redirect, line ~358) has no backend call that fires on every login, only conditional ones (`by-email`, `link-google`), so this log line can only be added in the BFF, passing `tenantId` explicitly as an `extra` field (the BFF `AppLogger.enrich()` only auto-populates `tenantId` when a request-scoped tenant context exists, which it doesn't yet during the pre-auth OAuth callback).
   - **Dropped (2026-08-12, post-implementation review):** a "Dev auth used" log line + staging-only alert on `devLogin()` was built, then removed before merge — `ENABLE_DEV_AUTH` is unreachable in production and, in staging, is exercised only by Playwright/E2E harnesses, not real usage worth monitoring. No log line, metric, or alert for dev-auth usage exists in this story's final scope. `devLogin()`'s customer branch still calls `/internal/customers` directly (never through `handleTenantLogin()`), so it correctly emits no "Customer login" line either — dev-auth logins are invisible to these counters entirely, by design.
2. Define Terraform log-based counters (in `modules/monitoring`, built by S35) for each of the above, with a dashboard panel per counter.

**Cross-tool review fixes (Codex, PR #359, 2026-08-12):**
- **`correlationId` was silently dropped from the "Notification failed" log line.** `BaseNotificationDto` (every notification DTO's base interface) always carries `correlationId: string`, but `dispatchTemplates`/`dispatchTemplatesToMany`'s own parameter type narrowed the incoming `dto` to `{ tenantId, eventId }`, discarding the field before it ever reached `saveFailedLog()`. Widened both signatures (and `saveFailedLog`'s own params) to include `correlationId`; no call site needed changes, since every real caller already passes an `input` object whose actual runtime type is a superset of the widened signature.
- **`errorMessage: String(err)` could leak PII into Cloud Logging.** Dispatcher/SMTP error text is arbitrary and can embed the recipient's email address (e.g. `SelectiveFailDispatcher`'s own `dispatch failed for ${message.to}` pattern, used elsewhere in this same spec file). Added `redactEmailForLogging()` (`src/shared/utils/redact-email-for-logging.ts`, mirrors the existing `redactStoragePathForLogging` precedent) and applied it only to the **log line** — `NotificationLog.errorMessage` (the DB row, `log.markFailed()`) keeps the full, unredacted message, since DB access is already access-controlled differently than a Cloud Logging stream. Deliberately not a blanket fix inside `AppLogger` itself: `NotificationDispatcherAdapter` already logs a raw recipient email (`to: message.to`) as an intentional structured field elsewhere, and a shared logger-level redaction would have silently mangled that legitimate use.
- **The 6 dashboard widgets originally broke down every counter by `tenant_id`** (`groupByFields`, `STACKED_BAR`, titled "(by tenant)"). Cloud Monitoring caps a chart at ~50 rendered series; past that a widget silently truncates — tenants beyond the cap just stop appearing, no error anywhere — as this platform's active tenant count grows, which is the intended trajectory. A live per-tenant drill-down (Cloud Monitoring `dashboardFilters`) was considered for this story and deferred to **M17-S56**: that JSON schema is new to this codebase, validated server-side only (same caveat this module's header comment already states for its MQL bodies), and this session has no path to a live staging apply to confirm it renders correctly. Switched all 6 widgets to aggregate totals (`crossSeriesReducer = "REDUCE_SUM"`, no `groupByFields`, `LINE`, titled "(total)") — `tenant_id` stays a label on the underlying log-based metric (unchanged), so an operator can still drill into one tenant via Cloud Logging's own filter (`jsonPayload.tenantId="..."`) without a second, unverified dashboard mechanism.
- Codex's other two findings on this PR were resolved as a side effect of the customer-login relocation above, not by a separate fix: the backend `find-or-create-customer.use-case.ts` correlationId gap no longer applies (that use case no longer logs at all), and the dev-auth-alert-related acceptance criterion no longer exists (dev-auth logging/alerting was dropped from this story's scope, above).

**Acceptance criteria:**
- [x] Each new logger call ships with a unit test asserting the log line's structured fields, `tenantId` and `correlationId` included, at its specific call site (`request-booking.use-case.spec.ts`, `approve-booking.use-case.spec.ts`, `complete-booking.use-case.spec.ts`, `base-notification.use-case.spec.ts` — including a dedicated redaction test — and the BFF's `auth-controller-flow.service.spec.ts` for the customer-login and staff-login lines) — verified 2026-08-12: backend/BFF tests pass across all touched spec files; `terraform test` (22 runs, `modules/monitoring`) covers the 6 counters' filters/tenant_id extraction and the dashboard's aggregate (non-per-tenant) widget shape
- [x] Each counter's dashboard panel renders with live data in staging — verified 2026-08-12 end-to-end against real staging: merge to `main` triggered a real `terraform apply` (staging) creating all 6 `google_logging_metric` resources and updating the dashboard (job 31610114297, "Apply complete! Resources: 6 added, 1 changed"); real booking-request/approve/complete and staff-login actions taken against staging produced matching log lines (`gcloud logging read`, correct `tenantId`) and nonzero time-series points on the actual metric (`gcloud monitoring` REST API on `ikaro-staging-booking-approved`: deltas of 1, 2 across consecutive 1-minute windows matching the real approvals made); dashboard visually confirmed by the user in the Cloud Monitoring console

**Dependencies:** M17-S35 (dashboard module must exist first)

---

### M17-S55 — OTel metrics + Managed Prometheus export pipeline ✅ Done

**Agent:** `devops` + `backend-ts` + `bff-ts`
> Agent scope: `backend-ts` and `bff-ts` = instrumentation.
**Complexity:** M
**Docs to load:** `docs/OBSERVABILITY_STRATEGY.md`, `docs/ENGINEERING_RULES_INFRA.md` § Cloud Run CPU throttling (the OTel-pipeline incident history), `infra/docker/otel-collector/README.md`

**Split out of M17-S35, 2026-08-08.** Deferred, no urgency trigger yet — revisit once real post-launch traffic makes request-level percentile metrics (not just log-based counters) worth having. Captured here as a real backlog item, not left as prose in a doc, per the "mature company, have both" direction decided 2026-08-08: log-based metrics remain right for business/audit-style events (S35/S54); this story is for infra/request-level performance signals that log-based metrics approximate poorly (native latency histograms, per-route throughput).

**Description:**
1. Re-enable OTel SDK metrics: change `packages/observability/src/otel-tracing.ts`'s `bootstrapTracing()` from `metricReaders: []` to a real `PeriodicExportingMetricReader`. **New dependencies required** (confirmed via story-discovery, 2026-08-12: neither exists in `packages/observability/package.json` today) — add `@opentelemetry/sdk-metrics` (for `PeriodicExportingMetricReader`) and `@opentelemetry/exporter-metrics-otlp-http` (matching the existing `OTLPTraceExporter`'s HTTP protocol, for consistency with the traces side) as direct dependencies of `@ikaro/observability` — never added directly to either app's own `package.json`, same rule the existing trace packages already follow (`docs/OBSERVABILITY_STRATEGY.md`'s no-restricted-imports note).
2. Wire the collector's metrics pipeline: `infra/docker/otel-collector/config.yaml` has a commented-out stub (`# Metrics pipeline stub — deferred to a future story (googlemanagedprometheus exporter)`) — build it out, exporting to `googlemanagedprometheus`.
3. Add real instrumentation (counters/histograms) at the call sites that matter. **Decided during implementation, 2026-08-12:** no custom app-code instrumentation was written. `@opentelemetry/instrumentation-http` (already active for tracing, via `getNodeAutoInstrumentations()`) emits an `http.server.duration` histogram per route automatically, once a real `MeterProvider` exists — re-enabling `metricReaders` alone is sufficient for request count + duration on `POST /v1/bookings`, filterable by its `http.route` label. Structurally simpler than a hand-written `Counter`/`Histogram` (no new instrumentation code, generic per-route coverage instead of one hand-picked endpoint) and consistent with this story's own "per-route throughput" framing above. Confirmed against the real pinned `instrumentation-http@0.220.0` source: the emitted metric name is the *old* semconv `http.server.duration` (unit `ms`), not the newer `http.server.request.duration` — this repo doesn't set `OTEL_SEMCONV_STABILITY_OPT_IN`, and changing that is out of scope here (it would also rename trace-span attributes the existing `requestHook` code in `otel-tracing.ts` depends on).
4. **IAM is already satisfied, not a new grant:** S17's IAM table already grants both `ikaro-backend@`/`ikaro-bff@` runtime SAs `roles/monitoring.metricWriter`, unused today.
5. **Apply the same careful, isolated empirical verification this repo's OTel tracing pipeline has already needed three separate times** (a `ParentBasedSampler` default silently dropping most spans, `OTLPTraceExporter`'s concurrency limit silently rejecting exports, Cloud Run's CPU throttling starving the batch-flush timer — all real incidents, all caught only via live, empirical verification, not code review alone; full history: `docs/ENGINEERING_RULES_INFRA.md` § Cloud Run CPU throttling). Enabling the metrics half deserves the same rigor, not a quick toggle bundled into a bigger story. **The three specific checks this means for the metrics path (added via story-discovery, 2026-08-12 — see Acceptance Criteria below for the concrete form each takes.)**
6. **Stale-reference sweep, same commit (added via story-discovery, 2026-08-12):** this story flips a state that several files currently document as the deliberate, correct steady-state — update all of the following, not just the code:
   - `docs/ENGINEERING_RULES_INFRA.md` § Cloud Run CPU throttling — the `metricReaders: []` fix narrative needs a note that metrics are now intentionally re-enabled, with the new timer-starvation risk documented per AC below.
   - `docs/ANTI_PATTERNS.md` — the row documenting "`new NodeSDK({...})` constructed without disabling metrics" as an anti-pattern needs updating: metrics are no longer universally wrong to enable, only wrong to enable *without* the safeguards this story adds.
   - `docs/OBSERVABILITY_STRATEGY.md` — the file-level superseded-banner and `## Overview`/`## Prometheus Metrics` sections currently say "no native metrics layer exists yet (deferred, M17-S55)" — flip once this story ships.
   - `infra/docker/otel-collector/config.yaml` — remove/replace the "Metrics pipeline stub — deferred to a future story" comment now that the pipeline is real.
   - `infra/docker/otel-collector/README.md` — its "Follow-up, same day: a third, unrelated bug" section explicitly says "the metrics pipeline stays deferred until M17-S55 needs it" — update once it's built.
   - This same file (`plan/M17-CLOUD-DEPLOY.md`) — S34's own description text (around line 1307) makes the same "M17-S55 owns re-enabling it" forward-reference; update once done.

**Cost note (2026-08-08, verified against GCP's published pricing):** at this project's current/near-term traffic volume, Managed Prometheus's per-sample billing ($0.06/million samples) and Cloud Monitoring's log-based-metrics billing ($0.2580/MiB beyond a 150 MiB/month free tier) both round to ~$0/month — the deferral here is about engineering complexity and verification rigor, not cost.

**Acceptance criteria:**
- [x] `metricReaders` re-enabled in code (`packages/observability/src/otel-tracing.ts`, unit-tested in `otel-tracing.spec.ts`, `tsc --noEmit` clean on both `apps/backend` and `apps/bff`). **Live-verified in staging, 2026-08-12** (post-merge deploy, PR #362 → `main` → `deploy-staging.yml`): no traces regression — the trace pipeline continued operating normally alongside the newly re-enabled metrics reader.
- [x] Collector's metrics pipeline coded (`infra/docker/otel-collector/config.yaml`'s `metrics:` pipeline + `googlemanagedprometheus` exporter) and validated against the real pinned collector binary (`docker run ... validate`, exit 0; full `Dockerfile` build also succeeds). **Correction (cross-tool PR review, 2026-08-12):** the pinned digest's own `--version` output reports `otelcol-contrib version 0.158.0`, not the `0.157.0` this file and the Dockerfile's own comment assumed — checked directly (`docker run <pinned-digest> --version`), not inferred from the tag name. The Dockerfile/README's pre-existing `0.157.0` references predate this story (M17-S34) and are left as-is here rather than retroactively edited without knowing the original circumstances of that pin; this story's own new claim is corrected to match the verified reality. **Live-verified in staging, 2026-08-12:** deployed revision's collector image digest (`sha256:d390c065...`) confirmed byte-for-byte identical to `build-otel-collector.yml`'s push for this exact commit; a real GMP-sourced panel query against `prometheus.googleapis.com/http_server_duration_milliseconds/histogram` returned real data (see below) — the widget renders correctly.
- [x] Native histogram (`http.server.duration`, `POST /v1/bookings` via `http.route` filter) confirmed available through existing auto-instrumentation, no new app code (see Description step 3) — Terraform widget added (`booking_creation_latency_widget` in `infra/terraform/modules/monitoring/main.tf`, `terraform validate`/`fmt`/`test` all clean). **Fixed via cross-tool PR review, 2026-08-12:** the first version used `timeSeriesFilter` + `perSeriesAligner = "ALIGN_PERCENTILE_99"` directly on the raw histogram — confirmed invalid against Cloud Monitoring's own `Aligner` API reference (that aligner is valid only for `GAUGE`/`DELTA` distributions, never `CUMULATIVE`, and GMP-exported OTLP histograms are cumulative). Now uses `timeSeriesQuery.prometheusQuery` (native PromQL `histogram_quantile(rate(..._bucket[5m]))`) instead — sidesteps the aligner-type mismatch entirely. **Live-verified in staging, 2026-08-12 — exact match, no correction needed:** a real `POST /v1/bookings` request (201) produced a time series at exactly `metric.type="prometheus.googleapis.com/http_server_duration_milliseconds/histogram"`, `resource.type="prometheus_target"`, `metric.label.http_route="/v1/bookings"`, `metric.label.http_method="POST"` — the widget's own PromQL string, verified byte-for-byte via the Cloud Monitoring API (`timeSeries.list`) and cross-checked visually in Metrics Explorer.
- [x] **Timer-starvation check (direct analog of the CPU-throttling bug — same mechanism, a different processor):** `PeriodicExportingMetricReader` is timer-driven, exactly like the traces-side `BatchSpanProcessor` already proven vulnerable to `run.googleapis.com/cpu-throttling: "true"` starvation. **Live-verified in staging, 2026-08-12:** observed a genuinely idle 5-minute window (23:19:11–23:24:05 UTC, zero deliberate requests) via the Cloud Monitoring API — 6 consecutive successful export points, timestamped exactly ~60s apart (23:19:23, 23:20:23, 23:21:23, 23:22:23, 23:23:23, 23:24:23), zero gaps, zero export-error log lines on `ikaro-bff` for the same window. The periodic reader's background timer fired reliably every interval with no request-driven CPU allocation — no starvation observed.
- [x] **Export concurrency/rejection check:** determine whether `OTLPMetricExporter` (http) has a concurrency cap analogous to `OTLPTraceExporter`'s default `concurrencyLimit: 30` (which silently rejected exports past that limit — 598 rejections in ~80 minutes on staging, before being fixed). **Confirmed via cross-tool PR review, 2026-08-12: yes** — `OTLPMetricExporterOptions` extends the same `OTLPExporterConfigBase` as the trace exporter and shares the identical library default of 30, verified against the real `@opentelemetry/otlp-exporter-base@0.220.0` source. Code now sets `concurrencyLimit: 200` explicitly (`buildOtlpMetricExporterOptions()`), carried over from the trace exporter's value as a starting point. **Live-verified in staging, 2026-08-12:** zero "Concurrent export limit reached" (or equivalent) log lines on either `ikaro-backend` or `ikaro-bff` across a 20-concurrent-request burst plus real traffic — consistent with, not contradicting, the limit being sufficient at current staging volume. **Residual note:** unlike the trace exporter's 200 (empirically sized from measured staging rejections at real production-scale traffic), this number has not been stress-tested at comparable volume — the same posture the trace exporter's 200 originally shipped with before its own real-traffic validation. Revisit if rejections appear once real tenant traffic exists.
- [x] **Temporality/aggregation correctness check:** confirm the exporter's default temporality is cumulative (Google Managed Prometheus's requirement) rather than assuming OTLP's default "just works" — verify against a real GMP-sourced query, not just that the collector accepts the data without error. Code sets `temporalityPreference: CUMULATIVE` explicitly (see `buildOtlpMetricExporterOptions()`), matching GMP's requirement. **Live-verified in staging, 2026-08-12:** the real `timeSeries.list` response for `prometheus.googleapis.com/http_server_duration_milliseconds/histogram` shows `"metricKind": "CUMULATIVE"`, `"valueType": "DISTRIBUTION"` — `temporalityPreference: CUMULATIVE` is genuinely honored end-to-end, not just set in code.

**Bonus finding, live-verified 2026-08-12, not a blocker:** one collector-side (not app-side) metrics export failure was observed on the new revision's very first export cycle post-deploy — `googlemanagedprometheus` exporter, `context deadline exceeded` against its `timeout: 2s`, 70 items dropped (`ikaro-backend-00078-26p`, `service.instance.id: 14af6d19...`, 23:10:58 UTC, ~53s after the revision became Ready). This matches the exact same cold-start pattern already well-documented for the `googlecloud` (traces) exporter in this pipeline's history (`docs/ENGINEERING_RULES_INFRA.md` § Cloud Run CPU throttling, `infra/docker/otel-collector/README.md`) — a fresh collector instance's first gRPC/auth-channel setup to `monitoring.googleapis.com` exceeding the 2s deadline. Zero repeats observed since (checked the full window on this revision) — consistent with a one-time cold-start cost, not a persistent problem, same conclusion this codebase already reached for the analogous traces-side behavior after its own extended observation.
- [x] Stale-reference sweep (Description step 6) completed in the same commit — all 6 named files updated: the former `ENGINEERING_RULES.md`, `docs/ANTI_PATTERNS.md`, `docs/OBSERVABILITY_STRATEGY.md`, `infra/docker/otel-collector/config.yaml`, `infra/docker/otel-collector/README.md`, this file (S34's forward-reference). **Deepened via cross-tool PR review (CodeRabbit, 2026-08-12):** the first sweep only updated each file's top-level banner/summary; CodeRabbit found `docs/OBSERVABILITY_STRATEGY.md` still had 4 deeper stale spots — the `## NestJS OTel Implementation` scope line, an embedded `bootstrapTracing()` code sample still showing `metricReaders: []`, the `## SLOs` section's "no Prometheus pipeline deployed" banner, and a trace-propagation diagram's "traces only" labels. All fixed; the embedded code sample now shows the real metrics reader + a new `buildOtlpMetricExporterOptions()` illustration, matching the actual `otel-tracing.ts`.
- [x] **Tenant_id invariant check (found via cross-tool PR review, CodeRabbit, 2026-08-12):** CLAUDE.md §2 rule 8 requires `tenant_id` on every metric, but the `http.server.duration` histogram this story relies on carries none — confirmed structurally impossible via the auto-instrumentation path: `instrumentation-http@0.220.0`'s metric attributes come from a fixed internal function (`getIncomingRequestMetricAttributes()`) with no hook to inject request-scoped context, verified against the real pinned source. **Decision (user, 2026-08-12): documented as a scoped exception**, not a blocker — added to `docs/OBSERVABILITY_STRATEGY.md`'s `## Overview`, with the same cardinality rationale `## Loki Label Strategy` already applies to logs (`tenant_id` as a label multiplies series count; tenant drill-down stays available via logs/traces, which already carry it). A future tenant-scoped request metric would need custom instrumentation (an interceptor reading `RequestContext`) as its own story, not a retrofit here.
- [x] **CI/CD deployment race (found via cross-tool PR review, CodeRabbit, 2026-08-12):** `deploy-staging.yml` and `build-otel-collector.yml` trigger independently on push to main, filtered to disjoint paths, with no cross-workflow dependency — confirmed via the actual workflow files, not assumed. A commit touching both path sets (this one) could have `deploy-staging.yml` resolve `otel-collector:latest` before `build-otel-collector.yml`'s `push` job finished publishing, deploying app code paired with the old, metrics-less collector image and reproducing the exact 404 export-loop this pipeline has already hit three times. **Fixed in this PR:** `deploy-staging.yml`'s `check-current` job gained a new step that finds the most recent commit touching `infra/docker/otel-collector/` via `git log`, then polls GitHub's Actions API for a successful `build-otel-collector.yml` push run at or after that commit (same idiom already established in `infra-deploy.yml`'s `foundation-applied-check`, adapted for a bounded poll since this workflow is fully automatic with no approval gate). Validated with `zizmor`, `actionlint`, and a YAML parse, all clean. `deploy-production.yml` doesn't need the equivalent fix — it's `workflow_dispatch`-only (a human manually promotes an already-verified staging SHA), no automatic push trigger, no race.

**Implementation note (2026-08-12):** everything checkable from a coding session without staging/GCP access is done: app code, collector config, Terraform widget + module tests, the CI ordering fix, the tenant_id documentation, and the doc sweep (both passes). The three explicit empirical-verification checks and the dashboard panel's live rendering are unchecked by design, not overlooked — this story's own §5 explicitly calls for live, empirical verification "not code review alone," matching the discipline this exact pipeline has needed three times before. Whoever deploys this to staging should run those checks before considering the story done, then check the remaining boxes. Two rounds of cross-tool review ran against this PR (Codex via `/pr-review`, then CodeRabbit) — findings from both are reflected above; `.claude/commands/pr-review.md` was also updated with the specific gaps this review surfaced (primary-source verification mandate, checklist-as-floor reframing, metric-tenant_id check, cross-workflow-ordering check), so future reviews are more likely to catch this class of issue on the first pass.

**Dependencies:** M17-S35, M17-S54 (conceptually — same dashboard/monitoring foundation; not a hard blocker)

---

### M17-S56 — Split Engineering/Business dashboards + per-tenant drill-down (Cloud Monitoring `dashboardFilters`) ✅ Done

**Agent:** `devops`
**Complexity:** M (expanded 2026-08-13, via story-discovery — see below)
**Docs to load:** `infra/terraform/modules/monitoring/main.tf` (S54's `business_counter_widgets` local + the `dashboard_widgets` concat + `google_monitoring_dashboard.main` — this story's starting point), `infra/terraform/modules/monitoring/outputs.tf`, `infra/terraform/envs/staging/outputs.tf`, `infra/terraform/envs/prod/outputs.tf`

**Split out of M17-S54, 2026-08-12, via cross-tool PR review (Codex).** Deferred, no urgency trigger — unlike S46/S55, this isn't a growing-problem-if-left-undone item. S54's 6 business-counter widgets (bookings requested/approved/completed, notification failed, customer/staff logins) render aggregate totals across all tenants (`crossSeriesReducer = "REDUCE_SUM"`, no `groupByFields`) rather than a per-tenant breakdown — a per-tenant `STACKED_BAR` design was tried first and reverted in S54 itself, since Cloud Monitoring silently truncates a chart past ~50 rendered series, and a per-tenant breakdown would eventually hit that as active tenant count grows. Today, drilling into one tenant's numbers means a manual Cloud Logging query (`jsonPayload.tenantId="..."` — every one of the 6 log lines already carries this field) — fully functional, not degraded by tenant growth, just a manual step instead of a dashboard control. This story would replace that manual step with a live, in-dashboard filter.

**Expanded 2026-08-13, via story-discovery (user decision):** the single combined dashboard (`google_monitoring_dashboard.main`) mixes infra/ops signals (Cloud Run request count, latency, instance count, Cloud SQL, Pub/Sub DLQ depth, the S55 GMP `POST /v1/bookings` p99 latency widget) with S54's 6 business-counter widgets on one page — confusing for two different audiences (SRE/on-call vs. business-facing) and slow to load. This also sharpens the original per-tenant filter design: a `tenant_id` filter is meaningless sitting above widgets that carry no `tenant_id` label (all the infra ones) — it only makes sense on a dashboard scoped to the widgets that actually have that label. Rather than defer the split to a separate story, the user chose to fold it into this one so the filter lands on the right dashboard from the start, in one live-apply/verify pass instead of two.

**Description:**
1. Split `google_monitoring_dashboard.main` into two resources:
   - `google_monitoring_dashboard.engineering` — `displayName = "Ikaro ${var.environment} — Engineering"` — `service_widgets`, `latency_widgets`, `instance_count_widgets`, `sql_widgets`, `pubsub_widgets`, `booking_creation_latency_widget` (S55's GMP p99 widget — a performance signal, not a business count, stays here)
   - `google_monitoring_dashboard.business` — `displayName = "Ikaro ${var.environment} — Business"` — `business_counter_widgets` only (the 6 widgets that actually carry a `tenant_id` label)
   - Every widget from the current combined `dashboard_widgets` concat must land in exactly one of the two — none dropped, none duplicated.
2. Add a `dashboardFilters` block to `google_monitoring_dashboard.business` only. Concrete JSON shape (confirmed 2026-08-13 via story-discovery against Google's `DashboardFilter` API reference, `com.google.monitoring.dashboard.v1.DashboardFilter` — resolves this story's own previously-open "what shape, and scoped how" question):
   ```hcl
   dashboardFilters = [
     {
       labelKey   = "tenant_id"
       filterType = "METRIC_LABEL"
     }
   ]
   ```
   `labelKey` is the bare label name (not `metric.label.tenant_id`). Deliberately omitting `templateVariable` makes this a **pinned filter**: per Google's docs, a pinned filter "auto-applies to every widget whose data includes the label key" with zero per-widget query edits — since only `business_counter_widgets` carry `tenant_id`, the filter naturally scopes itself to exactly those 6 charts by living on the `.business` dashboard, no explicit widget list needed. `stringValue` is also omitted so no tenant is pinned by default — matches AC "default view unchanged." A pinned filter (not a `templateVariable`-based variable) is confirmed to be an interactive console control ("the toolbar provides menus for pinned filters... use these menus to change the value for the current session") — matches this story's "letting a viewer pick one tenant in the console UI" requirement without needing `${variable}` interpolation in each widget's query.
3. **Split the `dashboard_id` output chain** — currently one output threaded through 3 files: `infra/terraform/modules/monitoring/outputs.tf`'s `dashboard_id` (→ `google_monitoring_dashboard.main.id`), re-exported unchanged by both `infra/terraform/envs/staging/outputs.tf` and `infra/terraform/envs/prod/outputs.tf`. Replace with `dashboard_id_engineering`/`dashboard_id_business` in all three files (module + both env roots).
4. **Stale-reference sweep, same commit (Definition of Done):**
   - `infra/terraform/modules/monitoring/main.tf` lines 898–913 — the comment above `business_counter_widgets` currently says a per-tenant drill-down "was considered and rejected for this story" — update to describe the shipped design instead.
   - `docs/OBSERVABILITY_STRATEGY.md:840,842` — "one Cloud Monitoring dashboard per env" language → two dashboards per env.
   - `docs/OBSERVABILITY_STRATEGY.md:848` — `terraform output dashboard_id` instruction → the two new output names.
5. **Why this needs its own story, not a quick addition to S54:** the `dashboardFilters` JSON shape is new to this codebase — no widget in `modules/monitoring` uses it today. Like this module's MQL query bodies and log-based-metric filters (see the module's own header comment), it's a string the Cloud Monitoring API validates server-side only; `terraform validate`/`terraform test` (`mock_provider`) can confirm the JSON is syntactically well-formed but not that it actually parses into a working, renderable filter control. This needs a real staging `terraform apply` + a manual console check (pick a tenant, confirm the charts actually re-filter) before it can be trusted — the same discipline this module already applies to every other query body.

**Acceptance criteria:**
- [x] `google_monitoring_dashboard.engineering` and `google_monitoring_dashboard.business` both exist; every widget from the original combined dashboard appears in exactly one of the two, none lost or duplicated — verified 2026-08-13: `terraform test` asserts Engineering has `(3 × services) + 3 + 1 = 13` widgets and Business has exactly `6`, summing to the original combined count of `19`
- [x] `dashboardFilters` added to `.business` only: `labelKey = "tenant_id"`, `filterType = "METRIC_LABEL"`, no `templateVariable`/`stringValue` — verified 2026-08-13: `terraform test` asserts the exact JSON shape on `.business` and asserts `.engineering` has no `dashboardFilters` key at all
- [x] `dashboard_id_engineering`/`dashboard_id_business` outputs resolve correctly at both the module and each env root (`terraform output` in `envs/staging` and `envs/prod`) — verified 2026-08-13 via PR #364's merge-to-main auto-apply (`.github/workflows/infra-deploy.yml`, run 31699136717): staging `Apply complete! Resources: 1 added, 1 changed, 0 destroyed` — `dashboard_id_business = projects/729809528251/dashboards/c0d591a8-a04f-4ebb-95dc-b6899b529518`, `dashboard_id_engineering = projects/729809528251/dashboards/046a254a-f82a-4bad-8460-250dc3798e49` (same ID as the pre-existing combined dashboard — the `moved` block preserved its identity, exactly as intended); prod applied identically clean with its own real IDs. Both env roots' re-exported outputs resolved along with the module's own.
- [x] Live-verified in staging: both dashboards render post-apply with their correct widget sets; picking a tenant in `.business`'s console filter control actually re-filters the 6 business charts to that tenant's data, not just a clean `terraform apply` — verified 2026-08-13 two ways: (1) `gcloud monitoring dashboards describe` against the real `dashboard_id_business` confirms the stored config matches exactly what was intended (`dashboardFilters: [{filterType: METRIC_LABEL, labelKey: tenant_id, valueType: STRING}]`, no `stringValue`/`templateVariable`, all 6 widgets present with `REDUCE_SUM`/no `groupByFields`); (2) user confirmed directly in the Cloud Monitoring console — both dashboards render, the filter control offers `*` (all tenants) alongside real `tenant_id` values, and selecting a specific tenant re-filters the 6 charts
- [x] The default (no filter selected) view on `.business` is unchanged, by construction — `stringValue` is omitted from the `dashboardFilters` entry, so no tenant is pinned by default and `business_counter_widgets`' own widget definitions are untouched (still `REDUCE_SUM`, no `groupByFields` — verified 2026-08-13 by the pre-existing `business_counter_widgets_are_aggregated_not_grouped_by_tenant` test, now pointed at `.business`)
- [x] `terraform test` (`modules/monitoring`) updated for the two-dashboard resource shape — verified 2026-08-13: `terraform test` — 25 passed, 0 failed, including 2 new dashboard-split runs and 2 new `dashboardFilters` runs
- [x] Stale-reference sweep items above completed in the same commit — verified 2026-08-13: `main.tf` lines 898–913 rewritten to describe the shipped filter (not "considered and rejected"); `docs/OBSERVABILITY_STRATEGY.md`'s file-level banner (line 3) and `## Dashboards` section (lines 840, 842, 848) both updated to the two-dashboard shape and the new output names; grepped `docs/`, `.claude/commands/`, `.github/workflows/` for any other `google_monitoring_dashboard`/`dashboard_id` reference — none found

**Implementation note (2026-08-13, updated post-merge same day):** everything checkable from this coding session is done — both dashboard resources, the filter, the split outputs, `terraform fmt`/`validate`/`test` all clean across the module and both env roots, and the full stale-reference sweep. Cross-tool PR review (Codex + CodeRabbit) caught a real gap before merge: the initial resource rename had no `moved` block, which would have destroyed the live combined dashboard and recreated it — fixed and confirmed in the real apply below. PR #364 merged, triggering `infra-deploy.yml`'s auto-apply on both staging and prod — both applied clean (`1 added, 1 changed, 0 destroyed`), resolving the outputs AC with real evidence. The one remaining item is the actual browser/console-interaction check (pick a tenant in `.business`'s toolbar, confirm the 6 charts re-filter) — not yet performed.

**Dependencies:** M17-S54 (the 6 business-counter widgets must exist first)

---

### M17-S36 — Cloud Armor origin lockdown (prod — enabled at go-live)

**Agent:** `devops`
**Complexity:** S
**Docs to load:** D5, S22

**Description:**
Closes the “bypass Cloudflare by hitting the LB IP directly” hole. `modules/edge` gains a Cloud Armor security policy on both backend services (web/bff NEGs): allow only Cloudflare’s published IP ranges (terraform `cloudflare_ip_ranges` data source, refreshed on apply), default deny-403. Health checks from Google infra are unaffected (they don’t traverse the external LB path). **Cost:** ~$6–8/mo. **Decision updated per review (2026-07-07): enabled at production go-live (S37 checklist), not deferred to “first real traffic”** — without it, the Cloudflare WAF/DDoS layer is bypassable and the §2 edge claim is advisory. Accepted that this nudges worst-case total to ~$52/mo (D12 note). The module still ships behind `var.enable_origin_lockdown` (so staging-style validation can run without it), but prod tfvars sets it `true` from day one. Optionally pair with Cloudflare **Authenticated Origin Pulls** later (documented as follow-up, not built).

**Acceptance criteria:**
- [ ] With flag on: direct `curl https://<LB-IP> -H 'Host: ikaro.online' -k` → 403; via Cloudflare → 200
- [ ] Prod tfvars has `enable_origin_lockdown = true` before S37 executes
- [ ] IP ranges come from the data source, never hardcoded

**Dependencies:** M17-S22

---

### M17-S49 — Disaster recovery runbook + staging restore drill

**Agent:** `devops`
**Complexity:** M
**Docs to load:** S13 (backups/PITR), S11 (state layout), S16 (`SECRETS.md`)

**Description:**
**Found in review (2026-07-07):** the plan has backups, PITR, rollback, and state versioning as *facts*, but no recovery targets, no tested restore procedure, and no recovery runbooks — and untested backups are not backups. This story writes `docs/RUNBOOKS.md` § Disaster Recovery and **executes the first restore drill against staging** before production go-live (S37 depends on this). <!-- doc-link:example -->

**What to produce:**
1. **Targets (documented, with rationale):** prod RPO ≤ 1h (PITR); staging RPO ≤ 24h (daily backup). RTO target: ≤ 2h for DB restore, ≤ 30min for app rollback (Cloud Run revision / re-promote previous SHA). These are commitments to yourself — revisit when the first paying tenant lands.
2. **Cloud SQL restore drill (executed now, then quarterly):** restore the latest staging backup into a **fresh instance** (`gcloud sql backups restore` → new instance), point a temporary backend revision at it, verify the app boots and a booking reads correctly, then destroy the instance (cost: cents/hour while it exists). Record date + duration + gaps in the runbook. Add a quarterly calendar reminder.
3. **Terraform state recovery:** procedure to list and restore a prior state generation from GCS bucket versioning (`gsutil ls -a` → copy generation back), including when to use it (corrupted state, bad apply) and when NOT to (drift — use `terraform plan` reconciliation instead).
4. **Secret rotation gone wrong:** Secret Manager retains prior versions — runbook: re-enable the previous version, redeploy (Cloud Run resolves `latest` at instance start), verify, then destroy the bad version. Note which secrets are paired (e.g. `jwt-secret` shared by three services — rotate = redeploy all three or sessions break).
5. **Alert routing recap:** one table — which alert (billing, uptime, 5xx, DLQ, SQL disk, ERROR burst) notifies whom, on which channel (S07 budgets + S35 policies). For a solo operator: email + phone-visible channel; document the intent to add a second recipient when one exists.

**Acceptance criteria:**
- [ ] `docs/RUNBOOKS.md` § DR covers all five areas with copy-pasteable commands <!-- doc-link:example -->
- [ ] Restore drill executed on staging: evidence (timings, instance name, verification steps) recorded; temp instance destroyed
- [ ] RPO/RTO targets stated and consistent with S13's backup/PITR configuration
- [ ] Quarterly drill reminder exists (calendar or scheduled issue)

**Dependencies:** M17-S27 (staging live); blocker for M17-S37

---

### M17-S50 — Production access & audit policy

**Agent:** `devops`
**Complexity:** S
**Docs to load:** M17 §2, S07/S08 (identities), S49

**Description:**
**Found in review (2026-07-07):** the security *mechanisms* exist (2FA, no keys, no SSH, WIF, audit logs) but there is no written policy — who holds what, what happens if the sole operator loses access, when access is reviewed. One short governance doc, proportionate to a solo-operated platform.

**What to produce (`docs/SECURITY_GOVERNANCE.md`, doc gate applies):** <!-- doc-link:example -->
1. **Role inventory:** the admin identity is the only human with org/project Owner; everything else (CI, runtime) is enumerated with its S08/S17 role set. Any new human gets least-privilege roles, never Owner.
2. **Break-glass account:** the second admin identity **created back in S07** (moved there 2026-07-07 — the lockout risk is live from Day 0). This story verifies and drills it (login + revoke test), documents the activation procedure + a log requirement (any break-glass use is written up). For a solo operator this is the difference between "lost my phone" and "lost the platform".
3. **Quarterly IAM review:** 15-minute checklist — `gcloud projects get-iam-policy` diff vs the documented inventory, SA key check (must stay zero), WIF binding check, dormant-identity removal. Same calendar cadence as the S49 drill.
4. **Audit log expectations:** Admin Activity logs (400-day default retention, free) are the baseline; decide and document Data Access logs per service (enable for Secret Manager and Cloud SQL at minimum — low volume, high forensic value; leave GCS data-access off until traffic justifies the cost).
5. **2FA statement:** hardware key (or authenticator minimum) on the admin Google account, Cloudflare, GitHub, Brevo — already required by S07/S09; this doc is where the requirement lives permanently.

**Acceptance criteria:**
- [ ] `docs/SECURITY_GOVERNANCE.md` exists covering the five areas <!-- doc-link:example -->
- [ ] Break-glass identity (created in S07) verified and tested (login + revoke drill), key stored offline
- [ ] Data Access audit logs enabled for Secret Manager + Cloud SQL via Terraform
- [ ] First quarterly review executed as part of this story (baseline)

**Dependencies:** M17-S08; parallelizable within Wave 5

---

## Wave 6 — Production go-live

---

### M17-S53 — Production BFF/IAM lockdown (TD38 Story B)

**Agent:** `devops`
**Complexity:** M
**Docs to load:** this file §2, S22 (edge), S37, and `docs/BFF_ARCHITECTURE.md` § Rate Limiting

**Description:**
TD38 Story A (staging) is merged and verified live: BFF's ingress locked to internal-only, its `allUsers` public invoker grant removed, `ikaro-web` authenticates to BFF with a Cloud Run IAM ID token plus an app-layer `X-Web-Internal-Key` shared secret (mirrors the existing BFF→backend pattern exactly), and BFF trusts a forwarded `X-Real-Client-Ip` header instead of guessing from CF-Connecting-IP/XFF. **None of this is wired for prod yet** — prod's BFF remains `INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER` with its public invoker grant intact (reachable by anyone on the internet via `bff.ikaro.online`, zero IAM-level gate), and `ikaro-web` has no VPC egress at all. This story must land **before** S37 — S37's own go-live checklist does not currently cover any of this, and running it as written today would activate prod with BFF still fully public.

**Resolve first — the ALB-reachability tradeoff (TD38's Open Question #1):** unlike staging (no edge/ALB module at all), prod's BFF sits behind Cloudflare + the global ALB (S22). Moving BFF to `INGRESS_TRAFFIC_INTERNAL_ONLY` (staging's shape) removes its ALB reachability entirely, foreclosing TD35's documented future path-routing migration (`/v1/*` → BFF NEG directly at the edge), which needs BFF reachable via the LB. The alternative — keep `INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER`, rely solely on removing the public invoker grant — achieves the same lockdown (Cloud Run IAM still rejects any unauthenticated call arriving via the LB) without closing off that future path. **Decide and document this choice before writing the Terraform below**, since it determines which ingress value ships.

**Scope:**
1. **Terraform — mirror staging's Story A changes for prod**, per the decision above:
   - BFF ingress: either `INGRESS_TRAFFIC_INTERNAL_ONLY` or keep `INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER` (per the resolved question); either way, remove `ikaro-bff` from `workload_cloud_run_public_invokers` in `infra/terraform/foundation/envs/prod/main.tf` (mirrors staging's equivalent change).
   - `ikaro-web`: add `vpc_egress`/`network_id`/`subnet_id` (mirrors `envs/staging/main.tf`'s `cloudrun_web` block) so it can reach BFF's internal-only ingress over the VPC.
   - `BFF_UPSTREAM_URL` for prod's web service: point at BFF's internal Cloud Run URI (`module.cloudrun_bff.service_uri` + `/v1`), the same way staging does — **not** the public `bff.ikaro.online` hostname, even if BFF keeps ALB reachability per the decision above. The public hostname stays only for the (IAM-rejected) LB path.
   - `BFF_AUTH_MODE=iam` on prod's `ikaro-web` Cloud Run env vars (currently unset — `apps/web/shared/lib/api/bff-auth.ts`'s `getBffAuthMode()` already hard-throws on this exact gap whenever `NODE_ENV=production`, so this is not optional once prod serves real traffic).
   - Confirm `web-internal-key`'s IAM accessor grants (Foundation `runtime-identities`, already unconditional for both envs) and its Secret Manager container/value (already created and populated in prod as an incidental TD38-rollout fix, 2026-08-01) are still correct — no new work here, just verify.
2. **Apply order:** per `infra/terraform/README.md`'s Foundation-vs-env-root secret-ordering gotcha (found during Story A's staging rollout), confirm prod's env-root apply actually creates/updates whatever this story touches *before* re-running Foundation's prod apply, if Foundation needs a change too.
3. **Live verification (repeat Story A's staging checks, against prod):**
   - Direct access to BFF's own `*.run.app`/internal URI from outside the VPC → blocked (ingress-level rejection or Cloud Run IAM 403, not a 200).
   - A real request through `https://ikaro.online` reaches BFF successfully (IAM token + `X-Web-Internal-Key` both correct) — note prod's actual browser-facing URL is `ikaro.online` (through Cloudflare + ALB), not a raw `*.run.app` URL like staging, so "web's own URL" in these checks means the real domain.
   - `client-ip-verify` debug log (prod's `LOG_LEVEL` defaults to `INFO` per S37 step 4 — temporarily raise to `DEBUG` for this verification pass only, then revert) shows a real requester IP, not `ikaro-web`'s own egress address.

**Acceptance criteria:**
- [ ] ALB-reachability question resolved and documented (this file + TD38 doc updated with the decision and why)
- [ ] BFF's `allUsers` public invoker grant removed in prod
- [ ] `ikaro-web` has VPC egress in prod, reaches BFF over the internal path with a valid IAM ID token
- [ ] `BFF_AUTH_MODE=iam` set on prod's `ikaro-web`; app boots and serves without the `getBffAuthMode()` startup error
- [ ] Direct unauthenticated access to BFF's internal URI fails (network-layer or IAM-layer rejection, not an app-level 401)
- [ ] A real request through `ikaro.online` shows the requester's actual IP in BFF's `client-ip-verify` log, not `ikaro-web`'s egress address
- [ ] This story's production BFF-lockdown acceptance criteria are recorded as complete, with the current ingress/IAM choice documented in §2

**Dependencies:** TD38 Story A (done, staging, PR #298; the TD38 file has since been closed out — see commit `e943bc7e2b`, which folded its Story C into M17-S28); M17-S22 (edge module); must complete before M17-S37

---

### M17-S37 — Production activation + first tenant

**Note (2026-12-13):** production activation is deferred by the owner. **M26-S39** (Billing launch readiness, the production go/no-go) is blocked on this story and on M17-S36 until it lands; M26's staging-only live checks were split out into M26-S43 and do not wait for it. US production items (Stripe live secret and webhook, the US-signup gate, the `USD_STRIPE_LIVE` smoke charge): see the Known open items of `plan/M28-STRIPE-US.md`, item 1.

**Agent:** `devops` + `backend-ts`
**Complexity:** L
**Docs to load:** this file §1–§2, UC-024, S26, S27, S53

**Note (2026-08-01, TD38):** this story's checklist below predates TD38 and does not itself cover BFF/IAM lockdown — that's **M17-S53**, a hard dependency added ahead of this story. Do not run this checklist until S53's acceptance criteria are all checked; otherwise prod goes live with BFF still fully public.

**Description:**
Runbook story mirroring S27 for prod, plus DNS cutover and the first real tenant. Execute in order; check every box.

**Note from M17-S24 (2026-07-21), corrected 2026-07-22 by TD30:** `enable_database` and `enable_edge` were originally both committed as `true`/ungated in prod's tfvars, meaning step 3 below was going to be the first-ever prod apply, creating all **251 resources** (database + edge + everything else) in one shot. `plan/M17-CLOUD-DEPLOY.md` changed this: both now default to `false`, decoupled from the registry/IAM/secrets containers specifically so M17-S27 doesn't secretly depend on this story running first. By the time this story runs, the registry/IAM/secrets containers will already exist from an earlier apply — **this story's actual remaining scope is narrower**: flip `enable_database=true` and `enable_edge=true` in `terraform.tfvars` (Terraform blocks a plan where only one is flipped — `variables.tf`'s cross-variable `validation`, not a mere `check`), then apply. `tf-deployer`'s core permission gaps (state-bucket `list`, project-level IAM management — see S08's corrected bullet) are fixed and proactively applied to prod's `tf-deployer` too, but only staging's apply has actually verified them live; prod's has never run (correctly — it's gated behind `production-infrastructure` approval, deliberately not approved during S24). **Prod's plan creates the `edge` module (ALB, Certificate Manager, Cloudflare DNS records) — resources no CI identity has exercised in *any* environment**, since staging has no Cloudflare resources at all. Budget time in this story for at least one live IAM-gap debugging pass on step 3, the same way M17-S24 needed several rounds for staging (missing APIs, missing `getIamPolicy`-class permissions, missing bucket-list permission, missing project-IAM-admin permission — each only surfaced by actually running the pipeline, never by reasoning about the role list alone). See `docs/BOOTSTRAP_LOG.md` for the full history.

**Further correction (2026-07-23, operational incident):** the "prod's apply-prod has never run" premise above is now partly out of date. A stale, pre-TD30 deployment request got approved by mistake (wrong commit, not this story), which — after recovery (the accidental database was deleted by hand; the accidental partial `edge` HTTP-redirect stub was destroyed by the follow-up correct-commit apply) — ended up exercising prod's real `apply-prod` for the first time anyway, against every module TD30 does *not* gate. Concretely: `network`, `registry`, `iam`, `secrets`, `storage`, `pubsub`, `scheduler`, `migrate_job`, `cloudrun_backend`, and `cloudrun_bff` are now genuinely live in prod (`backend`/`bff` both `Ready: True` at their `*.run.app` URLs — no database yet, so any DB-touching request will fail; no edge/LB/DNS in front of them, so they're not reachable via `ikaro.online`). This also surfaced and fixed the IAM gap this section already predicted: `tf-deployer` was missing `roles/compute.securityAdmin` (needed for `google_compute_firewall.deny_all_ingress` — `compute.networkAdmin` deliberately excludes firewall/SSL-cert permissions), now granted to both envs' `tf-deployer` SAs. Full incident detail: `docs/BOOTSTRAP_LOG.md`'s 2026-07-23 entry. **Net effect on this story:** step 3's IAM-gap risk is now smaller — the broad-strokes first-real-apply gap-hunting is done for every non-`edge` module. The `edge` module itself (ALB, Certificate Manager, Cloudflare DNS/cert issuance) remains genuinely unexercised — no cert or HTTPS backend was ever created during the incident, only the plain HTTP-redirect stub, which was destroyed again. Still budget time for step 3's `edge`-specific portion; just not for the rest.

**Go-live checklist:**
1. **OAuth consent verification:** submit the consent screen for Google verification (started back in Wave 5 per S10 — confirm status; production login for arbitrary users requires it).
2. **Prod secrets:** populate all values — **freshly generated, never staging’s** (`jwt-secret`, `internal-api-key`, `platform-admin-key`, `hotsite-revalidate-secret`, `web-internal-key` via `openssl rand -hex 64`; prod OAuth pair; prod Brevo SMTP key; DB user + `db-password` per the S13 out-of-band snippet). Record in `SECRETS.md`.
   **Every secret `envs/prod/main.tf` mounts needs at least one enabled version before `bootstrap_mode` is turned off (step 3), or revision creation fails.** Besides the values above and the billing values below: `db-migrator-password` (with the `ikaro_migrator` database role, the DDL user of the migrate job, created as in M17-S27 step 1), `openrouter-api-key`, `anthropic-api-key`, `openai-api-key`, `openrouter-management-api-key`, `turnstile-secret-key`, `asaas-api-key` and `asaas-webhook-token` (placeholders until M26-S39 sets the real values; a placeholder `asaas-api-key` must still have the live shape, `$aact_prod_` followed by a non-empty body, or the backend refuses to boot). `infra/terraform/SECRETS.md` is the catalog to check against.
   **Billing provider values (M28-S03 and M26-S01; the containers and the Foundation accessor grants already exist in production and are empty, populate them here, never earlier):**
   - **Stripe live key:** create a live key (`sk_live_` or a restricted `rk_live_`, never a test key) and populate `stripe-secret-key` with `gcloud secrets versions add ... --data-file=-` from a hidden prompt. Never print or paste it; record its kind and permissions in `SECRETS.md`.
   - **Stripe live webhook endpoint:** register it through the API (the production web origin plus `/v1/public/billing/webhooks/stripe`, explicit `api_version` `2026-12-16.endive`, exactly the six `enabled_events` named in the M28-S03 block of `plan/M28-STRIPE-US.md`), read it back with `GET /v1/webhook_endpoints/{id}`, and store its signing secret in `stripe-webhook-secret` straight from the response (it is shown once and never printed). The recipe is added to `docs/RUNBOOKS.md` by M28-S03.
   - **Key-mode check before step 5:** from M28-S03 the backend refuses to boot when `APP_ENV=production` holds a key that is not a live key: the Asaas key must start with `$aact_prod_`, the Stripe key with `sk_live_` or `rk_live_` (an empty or absent key is allowed). Confirm both prefixes as pass or fail only (read the first characters, never print the value) before the first promote; the Asaas prefixes come from the provider's documentation and have not been checked against a real key.
   - **The US production gate stays separate:** US signup, the `USD_STRIPE_LIVE` smoke charge and G1 to G7 are the owner's checks in the M28 plan's Known open items (item 1).
3. **Flip `enable_database=true` and `enable_edge=true` in `envs/prod/terraform.tfvars` (TD30 — Terraform rejects a plan where only one is flipped), then Prod Terraform apply** via the infra pipeline (`production-infrastructure` approval) — creates the real Cloud SQL instance and the edge module (S22): ALB, certs, Cloudflare records. Verify cert ACTIVE before cutover.
   **Then set `bootstrap_mode = false` in `envs/prod/terraform.tfvars` and apply, before step 5.** While it is `true`, `cloudrun_backend`, `cloudrun_bff`, `cloudrun_web` and the migrate job mount no secrets and the services probe `/`. Do this only once every mounted secret has a version (step 2) and both database users exist.
4. **Prod env vars:** `ENABLE_DEV_AUTH` **unset**, `LOG_LEVEL=INFO`, `OTEL_TRACES_SAMPLER_ARG=0.1`, `ALLOWED_ORIGINS=https://ikaro.online`.
5. **First promote:** run `deploy-production.yml` with the current staging-validated SHA. Approve after reviewing the diff summary. **This is also where S26's own deferred live-verification ACs get closed out** (marked `✅ Done` 2026-07-23 with two `⚠️ Not verified` annotations, since prod's `cloudrun_web`/`edge` didn't exist yet to test against): confirm the digest-pinned deploy actually promotes byte-identical images, and run the runtime-env smoke's "prove once" check (deliberately wrong Cloud Run env var on a scratch deploy or dry run) before/around this first real promote.
6. **Smoke through the edge:** `https://bff.ikaro.online/v1/health/ready` → 200 via Cloudflare (orange-cloud); login page loads on `https://ikaro.online`; browser login and authenticated calls use `https://ikaro.online/v1/*` with the host-only cookie (verify in Chrome and Safari). Verify origin lockdown active (S36): direct LB-IP access → 403.

   **Hotsite publish + Cloudflare cache (verify here too):** `apps/web/app/api/revalidate/route.ts`'s `revalidatePath`/`revalidateTag` calls only purge Next.js's own origin-level cache — they have no awareness of Cloudflare's edge cache sitting in front once `enable_edge=true`. If Cloudflare caches the hotsite HTML at its edge, a manager's publish action will correctly refresh the origin but the edge may keep serving the pre-publish version until Cloudflare's own cache separately expires. Before relying on "publish is instant" in prod, confirm whether Cloudflare's cache rules for `ikaro.online/*` bypass/short-TTL the hotsite paths, or add an explicit Cloudflare cache-purge API call to `/api/revalidate` alongside the existing `revalidatePath`/`revalidateTag` calls.
7. **First tenant (UC-024):** enable the production relay VM through the protected Foundation workflow, connect with IAP, and run the bundled script inside the VM:
   ```bash
   /usr/local/bin/provision-tenant.sh "<tenant-name>" "<slug>" "<admin-email>" "BR" "America/Sao_Paulo"
   ```
   **Not working today:** the script sources `lib/relay-auth.sh`, and no Foundation root passes `additional_scripts` to `modules/relay-vm`, so only `provision-tenant.sh` is installed on the VM and it fails at that line. The Foundation change is part of M26-S43; until it is applied, copy the scripts with their folder layout as `infra/terraform/modules/relay-vm/README.md` describes and run the copy.

   The script obtains the metadata-server identity token and reads both `platform-admin-key` and `internal-api-key`; no secret is copied to the operator machine or sent through `Authorization`. Verify the `201` response, asynchronous manager/invitation processing, and the tenant hotsite.
   Verify: `TenantProvisioned` handled (staff row + default templates seeded — M04/M11 behavior), invite email delivered, hotsite renders at `https://ikaro.online/<slug>`.
8. **E2E-lite against prod:** guest booking journey only (no dev-auth in prod by design) + manual staff approval pass.
9. **Observe for 30 min:** dashboards clean, no DLQ messages, no ERROR-burst alert, billing dashboard sane.
10. **Remove the now-permanent `enable_database`/`enable_edge` toggle (TD30 follow-through)** — as a separate apply, only after step 9 confirms stability, never bundled into the same apply as step 3's activation:
    1. In `infra/terraform/envs/prod/main.tf`, change `module "database"`'s `count = var.enable_database ? 1 : 0` to `count = 1` (hardcoded) — **not** removing `count` entirely. Same for `module "edge"`'s `count = var.enable_edge ? 1 : 0` → `count = 1`. This keeps the resource address exactly as `module.database[0]`/`module.edge[0]` — Terraform sees no change to the actual resources, only to how the count is computed. Removing `count` entirely instead would change the resource address (`module.database[0]` → `module.database`) and Terraform would plan to destroy and recreate a live, data-bearing Cloud SQL instance — the hardcoded-`count=1` approach avoids that entirely.
    2. Remove the `enable_database`/`enable_edge` variable declarations from `variables.tf` (including `enable_edge`'s cross-variable `validation` — no longer needed once neither can vary) and their entries from `terraform.tfvars`.
    3. **Tests, in order:** `terraform fmt`/`validate` clean → `terraform test` still green for `modules/database`/`modules/edge` (unaffected — they test the modules in isolation, not this call-site change, but confirm rather than assume) → live `terraform plan` against real `ikaro-prod` **must show 0 to add, 0 to change, 0 to destroy**. If it shows anything else, stop and investigate before applying — that means the `count` hardcoding didn't preserve the resource address as expected.
    4. Only apply once the plan confirms zero changes.
    5. Optional cleanup: `outputs.tf`'s `try(module.edge[0].lb_ip_address, "")` no longer needs the `try()` fallback once `edge` can never be absent — safe to simplify to a direct reference, but harmless to leave as-is.
11. Check the runbooks cover relay access and tenant provisioning, rollback, secret rotation, and **DLQ inspection + replay** (per the S19 contract: pull from the `-inspect` subscription, fix root cause, re-publish envelope to the source topic — safe via `eventId` idempotency). `docs/RUNBOOKS.md` already has provisioning, rollback and the dead-letter procedure; secret rotation is described in `infra/terraform/SECRETS.md`.

**Acceptance criteria:** checklist fully executed and recorded (step 2's billing provider values and key-mode check included); prod serving on `ikaro.online` behind Cloudflare; first tenant live; zero critical alerts in the first 24h.

**Dependencies:** M17-S11 to M17-S27, M17-S31, M17-S33 to M17-S36, M17-S49 (its executed restore drill included), M17-S50, M17-S54 to M17-S56 (that is all of Waves 2–5 per the wave table, except the cut S28 and S29), M17-S26, M17-S53

---

## Wave 7 — Post-launch product stories (do not block go-live)

> S38–S40 implement **customer custom domains** (tenant buys `www.beloauto.com.br` → serves their hotsite). ⚠️ **Doc gate first:** this capability has no UC. S38 begins by adding **UC-032 — Admin configures a custom hotsite domain** to `docs/USE_CASES.md` (the index is in that file) — per the repo rule “Missing UCs: do not implement until documented.”

---

### M17-S38 — Tenant custom domain: backend + BFF + dashboard settings

**Agent:** `backend-ts` + `bff-ts` + `frontend-ts`
**Complexity:** L
**Docs to load:** `docs/USE_CASES.md` (new UC-032), `docs/TENANTS_SETTINGS_SCHEMA.md`, `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md`, `docs/BFF_ARCHITECTURE.md`

**Description:**
1. **Docs first:** write UC-032 (main flow: admin enters domain → sees CNAME instructions → system verifies → domain activates; alt flows: verification pending/failed, domain removal, domain already claimed by another tenant).
2. **Backend (Platform context):** migration adding `custom_domain` (nullable, **globally unique**, lowercase-normalized) and `custom_domain_status` (`PENDING|VERIFIED|FAILED`) to `tenants` (expand/contract; register in `integration-global-setup.ts` same commit). Domain VO (`shared/value-objects/`): RFC hostname validation, no scheme/path, reject `ikaro.online` and subdomains (typed domain error + mapper branches per repo rule). Use cases: `SetTenantCustomDomainUseCase`, `RemoveTenantCustomDomainUseCase`, `GetTenantByCustomDomainUseCase` (the host-routing read — canonical single read, no bespoke query service). Public BFF endpoint `GET /v1/hotsite/domain-lookup?host=` → `{ slug } | 404` (rate-limited public tier; response cacheable 5 min).
3. **Dashboard UI:** field in tenant settings (hotsite section) with status chip + CNAME instructions (`CNAME www.beloauto.com.br → hotsites.ikaro.online`). Localization-ready pt-BR + en (repo rule); co-located `.spec.tsx`.
4. Verification worker: on save → `PENDING`; a check (triggered on save + retry via the existing cron path) resolves the domain’s CNAME/HTTP and flips status. Keep the check behind a port (`IDomainVerificationPort`) — infrastructure adapter does DNS-over-HTTPS lookup; unit-testable with an InMemory double.

**Route annotations:** every new backend route also declares `@RequiresFeature` or `@NoFeatureGate`, and `@SuspensionAccess` (CI-enforced; `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement).

**Tenant isolation:** global uniqueness on `custom_domain` is intentionally cross-tenant (a domain can belong to one tenant); conflict → typed error, never reveals the owning tenant.

**Acceptance criteria:**
- [ ] UC-032 documented before code (PR includes the doc commit first)
- [ ] Migration backward-compatible; uniqueness enforced at DB level
- [ ] Domain-lookup endpoint: found/miss/invalid-host specs; per-tenant settings specs; UI specs both locales
- [ ] Attempting to claim an already-claimed domain → 409 Problem Detail without leaking the owner

**Dependencies:** M17-S37 (prod live); UC-032 doc approval

---

### M17-S39 — Web host-based hotsite routing

**Agent:** `frontend-ts`
**Complexity:** M
**Docs to load:** `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md`, `apps/web/proxy.ts` + its spec, S38

**Description:**
`apps/web/proxy.ts` gains host routing: if the request `Host` is not a platform hostname (`ikaro.online`, `www.`, staging/run.app hosts — env-configured allowlist), resolve host → slug via the S38 lookup (through the canonical BFF transport; **the proxy runs on the server — no `bffClient`**; use a fetch helper under `shared/lib/` with unit tests, honoring the CSP/connect-src rules) with an in-memory TTL cache (5 min) to avoid a lookup per request. On hit: rewrite `/<path>` → `/{slug}/<path>` (public hotsite routes only). On miss: 404 page. **Scope decision (document in code + UC-032):** custom domains serve the public hotsite only; any auth/dashboard link on a custom-domain page points absolutely to `https://ikaro.online/...` (cookies never span customer domains). Audit hotsite components for relative links that would break under a custom host (login CTA, booking flow, sitemap/robots — exclude custom hosts from sitemap generation).

**Acceptance criteria:**
- [ ] Local simulation: `curl -H 'Host: www.beloauto.test' localhost:3000/` renders the mapped tenant hotsite
- [ ] Unknown host → 404; platform hosts unaffected (middleware spec matrix)
- [ ] Auth links absolute to the platform domain on custom-host renders
- [ ] Lookup helper unit-tested; middleware spec updated in same commit (CSP untouched or updated with spec per repo rule)

**Dependencies:** M17-S38

---

### M17-S40 — Cloudflare for SaaS custom hostnames

**Agent:** `devops` + `backend-ts`
**Complexity:** M
**Docs to load:** S22 edge module, S38, Cloudflare for SaaS docs (external)

**Description:**
> **⚠️ Design-verification gate (added 2026-07-08 — resolve at `/story-discovery` before any implementation):** Cloudflare for SaaS forwards custom-hostname traffic to the fallback origin with **`Host:` = the customer's domain and (by default) SNI = the custom hostname** — not `hotsites.ikaro.online`. Two consequences the design below does not yet answer: (1) the ALB URL map needs a **wildcard/default host rule → web NEG**, or customer-domain requests match no route; (2) under SSL **Full (strict)** the Cloudflare→origin TLS handshake fails, because the Google-managed cert can never cover `www.beloauto.com.br`. Verify current Cloudflare capabilities per plan tier and settle one option in writing here: custom **origin SNI / Host-header rewrite** (historically paid/Enterprise), per-domain certs at the ALB via Certificate Manager DNS authorization (changes the customer instruction beyond one CNAME), or a scoped origin-pull downgrade for the SaaS path (documented tradeoff). The story must not start until this gate is closed.

SSL + edge routing for customer domains. Cloudflare for SaaS on the `ikaro.online` zone: **fallback origin** `hotsites.ikaro.online` (new proxied record → the ALB; add the hostname to the LB cert + host rule → web NEG). First 100 custom hostnames free, then ~$0.10/mo each (record in cost model). Customer instruction stays `CNAME → hotsites.ikaro.online` (matches S38 UI). Integration: extend S38’s verification adapter to also create/delete the Cloudflare custom hostname via API (scoped token from S16 `cloudflare-api-token`, now also with SSL for SaaS permissions) when a domain is set/removed; hostname status (SSL pending/active) feeds `custom_domain_status`. Terraform manages the SaaS zone settings + fallback origin where the provider supports it; per-tenant hostnames are **API-managed by the app** (runtime data, not infrastructure — document this boundary).

**Acceptance criteria:**
- [ ] A real test domain (any owned spare) CNAMEs to the fallback origin → HTTPS works with a Cloudflare-issued cert → hotsite renders via S39
- [ ] Removing the domain in the dashboard deletes the custom hostname (no orphans; verify via API list)
- [ ] Tenant purge also deletes the tenant's Cloudflare custom hostname (M17-S51 item 4 leaves this to the custom-domain stories)
- [ ] Token scoped minimally; failure of the Cloudflare call surfaces as `FAILED` status, never a 500 to the admin UI
- [ ] Cost note updated (§1 table) with the per-hostname line
- [ ] Cloudflare for SaaS pricing re-verified against current Cloudflare docs before implementation (plan assumes 100 hostnames included + ~$0.10/additional/month, as of 2026-07-07)

**Dependencies:** M17-S38, M17-S39, M17-S22

---

### M17-S41 — Hotsite edge caching + purge-on-publish

**Agent:** `devops` + `frontend-ts`
**Complexity:** M
**Docs to load:** `docs/HOTSITE_DYNAMIC_ARCHITECTURE.md`, `apps/web/features/platform/hotsite/revalidate.ts` (ISR contract), S09 token

**Description:**
Today Cloudflare caches only static assets (default). Turn on HTML edge caching for hotsite pages — the CDN payoff — without serving stale content after an admin publishes:
1. **Cache rule (Cloudflare, prod):** cache eligible `GET` HTML for `ikaro.online/<slug>` hotsite routes + custom hostnames; **bypass** cookie-bearing requests, `/dashboard`, `/auth`, `/api`, `/bookings` and every authenticated tree. Edge TTL aligned with ISR (`revalidate = 300`), `stale-while-revalidate` semantics where available.
2. **Purge-on-publish:** the existing hotsite publish flow already triggers Next ISR revalidation (`HOTSITE_REVALIDATE_SECRET` path) — extend that same server-side handler to also call Cloudflare’s purge API (`purge by URL`: the slug’s hotsite URLs + custom hostname if any) using `cloudflare-api-token` (Cache Purge scope). Behind a port/adapter with an InMemory double; **best-effort**: purge failure logs ERROR but never fails the publish (TTL is the backstop — max 5 min staleness).
3. Verify `Cache-Control` emitted by Next for ISR pages cooperates (`s-maxage`) — adjust headers in one place (`next.config.ts` headers or the page segment config) if Cloudflare refuses to cache.

**Acceptance criteria:**
- [ ] Second anonymous hit on a hotsite → `cf-cache-status: HIT`; authenticated/dashboard routes always `BYPASS`/`DYNAMIC`
- [ ] Publish in the dashboard → hotsite change visible at the edge in seconds (purge proven), and within 5 min even if purge fails (kill-switch test)
- [ ] Purge adapter unit-tested; secret never logged
- [ ] Booking flow on a cached hotsite still works end-to-end (no caching of availability/API calls)

**Dependencies:** M17-S37 (+ S40 for custom hostnames coverage)

---

### M17-S42 — Documentation refresh to match deployed reality (full docs/ sweep)

**Agent:** `devops`
**Complexity:** M
**Docs to load:** entire `docs/` folder via `/docs-audit` (widened from the original infra-only scope). The 6 already-flagged docs (`docs/DEPLOYMENT_STRATEGY.md`, `docs/INFRASTRUCTURE_SETUP.md`, `docs/CI_CD_PIPELINE.md`, `docs/INFRASTRUCTURE_TOOLING_MAP.md`, `docs/COST_OPTIMIZATION_STRATEGY.md`, `docs/OBSERVABILITY_STRATEGY.md`) carry known specific fixes below. Likely additional candidates worth close attention (not yet verified, let `/docs-audit` confirm): `docs/GITHUB_WORKFLOWS_GUIDELINES.md` (CI/CD structure fully redone in Wave 3), `docs/TECH_STACK_DECISIONS.md`, `docs/BFF_ARCHITECTURE.md`. **`docs/RELEASE_LIFECYCLE_OPERATIONS.md` (flagged M17-S26, 2026-07-23):** unlike `docs/DEPLOYMENT_STRATEGY`, has no "superseded by M17" banner at all, and its § 4 Rollback Procedures / release flow describe an architecture that was never built here — Fargate (this repo is Cloud Run only, D1), Blue/Green deploys, Loki/Grafana (D9: OTel + Cloud Trace/Monitoring/Logging, no self-hosted stack at launch), AWS Secrets Manager (GCP Secret Manager only), a GitHub Action named "Release to Production"/"Rollback Production" (the real workflows are `deploy-production.yml` and `rollback-production.yml`, and the real rollback mechanism is a Cloud Run revision traffic-shift, not "reverts the container image to the previous tag").

**Description:**
**Already done:** `docs/RELEASE_LIFECYCLE_OPERATIONS.md` now describes the real stack, and no `docs/*.md` names SendGrid as the email provider or instructs a VPC connector. The full-sweep acceptance criteria below stay.

Run `/docs-audit` across the **entire `docs/` folder** (widened from the original infra-only scope — the whole milestone's decisions across Waves 1-6 need reconciling against every doc they could have affected, not just the 4 pre-identified ones), then update every doc `/docs-audit` flags to describe what was actually built (docs describe reality, not aspiration). Known specific fixes to verify regardless of what the audit finds: VPC connector → direct egress; pull → push; SA keys → WIF; Cloud Armor/IAP § → removed with a pointer to D4; secret catalog → live list; CI/CD § → the three real workflows; observability § → OTel + sidecar + managed backends (keep the self-hosted Grafana design as an explicitly-labeled *future option*, referencing D9's config-swap path); cost doc → §1 model; email provider references → Brevo, not SendGrid (S10). Also: revisit deployer SA scope-tightening (S08 note) and file follow-ups for anything intentionally deferred (manual business spans, Memorystore throttling, Authenticated Origin Pulls, staging edge). Each `.md` edit goes through the doc gate.

**Acceptance criteria:**
- [ ] `/docs-audit` clean across the full `docs/` folder afterwards (not just the previously-named subset)
- [ ] No doc still instructs creating SA keys, VPC connectors, or the IAP flow
- [ ] No doc still names SendGrid as the email provider
- [ ] Deferred-items list filed (issues or `td/` entries per repo convention)

**Dependencies:** M17-S37 (reality exists to document)

---

### M17-S43 — Client-side photo compression before upload ✅ Done

**Agent:** `frontend-ts`
**Complexity:** M
**Docs to load:** M115 IA § S01 (3-step signed-URL upload contract), `docs/TESTING_STRATEGY.md` § apps/web

**Description:**
Uploads currently go browser → V4 signed URL → GCS **raw** — a phone photo is 3–6MB. Resizing to ~1600px max-dimension WebP (~200–400KB) in the browser before the signed `PUT` cuts storage, egress, and hotsite page weight ~10× with no visible quality loss for service documentation. This is the single highest-leverage cost story for photos.

**What to implement:**
1. Shared helper `apps/web/shared/utils/compress-image.ts` (+ `.spec.ts` same commit, repo rule): input `File` → output `File`/`Blob`. Pipeline: `createImageBitmap(file, { imageOrientation: 'from-image' })` (EXIF rotation baked in — critical for phone photos) → draw to canvas capped at `MAX_DIMENSION=1600` preserving aspect ratio → `canvas.toBlob('image/webp', 0.8)`. Config (dimension/quality/format) as exported constants so tuning is one place.
   **Test-infra note (discovery finding, 2026-07-19):** jsdom has no real canvas implementation and `canvas` isn't a project dependency — the spec must fully mock `global.createImageBitmap` and the canvas 2D context/`toBlob`; no existing precedent in `apps/web` for this, build the mocks from scratch.
2. **Fallbacks (fail-open):** if `createImageBitmap`/WebP encoding is unavailable or throws, or if the compressed result is *larger* than the original (already-optimized images), upload the original — never block a booking flow on compression. `GCS_MAX_UPLOAD_BYTES` remains the server-side hard cap either way.
3. **Integrate at every consumer of the shared upload flow (discovery finding, 2026-07-19 — wider than "booking pickers + gallery manager"):**
   - `PhotoUpload.tsx`, `AfterServicePhotoUpload.tsx`, `GalleryImageManager.tsx`, `SingleImageUploadField.tsx` already call `uploadFileToSignedUrl` — add compression as a step before it's invoked.
   - `CustomerPhotoUpload.tsx` (customer submit-info photo flow) does **not** use the shared helper — it forks its own upload logic with its own inline `ALLOWED_CONTENT_TYPES` and a direct `fetch()` PUT. Refactor it onto `uploadFileToSignedUrl` as part of this story.
4. **Content-type contract — consolidate, don't patch in place (discovery finding, 2026-07-19):** the signed URL is V4-signed with `contentType` bound into the signature (`storage.service.port.ts`), and the `'image/jpeg' | 'image/png'` allowlist is independently duplicated in **9 places** today: backend `generate-attachment-signed-url.dto.ts` + `generate-hotsite-image-signed-url.dto.ts` (`z.enum`), BFF `bookings.controller.ts` + `hotsite-admin.controller.ts` (`z.enum`), and web `upload-to-signed-url.ts`, `customer/api.ts`, `booking/api/public.ts`, `tenant-settings.ts` (hardcoded TS unions) — plus a 10th, dead/unused declaration on `AttachmentSignedUrlRequest.contentType` in `@ikaro/types` that nothing imports. Rather than adding `'image/webp'` nine times, establish one canonical definition and have every layer derive from it:
   ```ts
   // packages/types/src/booking.dto.ts
   export const ALLOWED_IMAGE_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
   export type ImageContentType = (typeof ALLOWED_IMAGE_CONTENT_TYPES)[number];
   ```
   Backend/BFF Zod schemas become `z.enum(ALLOWED_IMAGE_CONTENT_TYPES)`; the four web files import `ImageContentType` instead of hand-rolling the union, and `upload-to-signed-url.ts`'s `DEFAULT_ALLOWED_IMAGE_TYPES` becomes `new Set(ALLOWED_IMAGE_CONTENT_TYPES)`. Delete the dead `AttachmentSignedUrlRequest` interface rather than updating it in place.
5. **No separate "compressing" state (implementation finding, 2026-07-19):** compression is a fast, synchronous in-memory step chained immediately before the existing "uploading" status in all 5 upload components — introducing a distinct visible sub-state would mean plumbing a new prop/i18n key across `SingleImageUploadField`'s 5 callers plus 3 more components for a barely-perceptible UX distinction. The existing "uploading" label already spans compress+upload as one continuous busy period; no new copy was introduced.

**Acceptance criteria:**
- [ ] A 5MB portrait JPEG from a phone uploads as WebP ≤ ~500KB, correctly oriented, and renders in the booking detail and hotsite gallery
- [ ] Compression failure or larger-result path falls back to the original file (specs for both)
- [ ] All 5 upload entry points (`PhotoUpload`, `AfterServicePhotoUpload`, `GalleryImageManager`, `SingleImageUploadField`, `CustomerPhotoUpload`) go through the shared `uploadFileToSignedUrl` helper — grep proves no raw-`File` PUT remains anywhere in `apps/web`
- [ ] `ImageContentType`/`ALLOWED_IMAGE_CONTENT_TYPES` defined once in `@ikaro/types` and imported by both backend DTOs, both BFF controllers, and all four web call sites — no duplicated literal union remains; dead `AttachmentSignedUrlRequest` interface removed
- [ ] Helper unit tests cover: resize math, orientation, fallback, size-comparison branch

**Dependencies:** none (post-launch; independently shippable)

---

### M17-S44 — Public hotsite images behind the edge (`img.ikaro.online`)

**Agent:** `devops`
**Complexity:** M
**Docs to load:** S22 edge module, S14 storage module, S41 (cache rules)

**Description:**
`GCS_PUBLIC_BASE_URL` currently points at `storage.googleapis.com` directly — every hotsite image view is uncached GCS egress (~$0.12/GB), which at scale costs more than storage itself. Serve the public bucket through the existing prod ALB + Cloudflare so the edge absorbs repeat views (~90% egress reduction on popular hotsites).

**What to implement:**
1. **Terraform (`modules/edge`):** a **backend bucket** (`google_compute_backend_bucket`, `enable_cdn=false` — Cloudflare is the CDN; don't pay twice) pointing at `ikaro-public-prod`; host rule `img.ikaro.online` → backend bucket; add the hostname to the Certificate Manager cert (DNS authorization) and a proxied Cloudflare record → LB IP. No new forwarding rule → **no new fixed cost** (reuses the existing ALB).
   - Note: the classic `CNAME c.storage.googleapis.com` shortcut is explicitly rejected — it breaks under Cloudflare SSL Full (strict) (GCS CNAME origin is HTTP-only). The backend-bucket path is the correct one.
2. **Cloudflare cache rule:** `img.ikaro.online/*` → cache everything, long edge TTL (30d). Safe **only if objects are immutable**: verify the upload flow writes unique object names per upload (it does per the `tenants/<id>/bookings/<id>/<file>` + generated-name pattern — confirm for hotsite gallery uploads too; if any path overwrites in place, fix to versioned names in this story rather than adding purge complexity).
3. **Config:** prod `GCS_PUBLIC_BASE_URL=https://img.ikaro.online` (and `NEXT_PUBLIC_HOTSITE_IMAGE_BASE_URL`, a runtime Cloud Run env var on `cloudrun_web`, not a build arg, S26). Staging keeps `storage.googleapis.com` (no LB there — D5); the env divergence is config, not code.
4. CSP check: if the web `connect-src`/`img-src` in `apps/web/proxy.ts` enumerates image origins, add the new hostname + spec (repo anti-pattern: silent CSP blocks).

**Acceptance criteria:**
- [ ] Hotsite image second view → `cf-cache-status: HIT`; first view → served via LB backend bucket (no `storage.googleapis.com` in prod page HTML)
- [ ] Object immutability confirmed for all public-bucket writers (or versioned naming fixed with specs)
- [ ] Staging unaffected; prod cert covers the new hostname; SSL Full (strict) end-to-end
- [ ] CSP updated with spec if applicable; Checkov clean

**Dependencies:** M17-S22, M17-S37 (prod edge live); pairs naturally with S41

---

### M17-S45 — Photo lifecycle & retention: booking photos expire, hotsite assets permanent ✅ Done

**Agent:** `devops` + `backend-ts` + `frontend-ts`
**Complexity:** M
**Docs to load:** S14 storage module, `docs/DATABASE_SCHEMA.md` (photo reference columns), LGPD context in `docs/BUSINESS_CONTEXT.md` if present

**Description:**
Two-in-one: cost ceiling + LGPD compliance. Customer vehicle photos are personal data; keeping them forever is a liability *and* linear cost growth. Decision (2026-07-07): **booking photos are deletable; hotsite/public assets are permanent** (tenant-owned marketing content, no lifecycle deletion).

**What to implement:**
1. **Terraform (`modules/storage`), uploads bucket only:**
   - Age 60d → `SetStorageClass: NEARLINE` (viewing a photo months later still works — Nearline is instant-access, just cheaper storage/pricier reads).
   - Age `var.booking_photo_retention_days` → `Delete`. Default **365** (confirmed at `/story-discovery`, 2026-08-14 — must be ≥ the tenant dispute/warranty window; it is a business + LGPD decision).
   - Scope rules with `matches_prefix = ["tenants/"]` so any future non-photo object class in this bucket isn't caught accidentally; document the constraint in the module README.
   - **Public bucket: explicitly NO age-based rules** — add a comment block stating the permanence decision so a future cost-trim doesn't "optimize" tenant marketing assets away.
2. **App-side graceful degradation (frontend-only — confirmed at `/story-discovery`, 2026-08-14):** after deletion, DB photo references dangle by design (no cleanup job — the storage layer is the source of truth for existence). No backend change needed: `get-booking-by-id.use-case.ts`'s `signPhotoUrls()` already signs blind with no existence check, and the photo `<img>` GET goes direct browser→GCS, never through our backend/BFF — so there is no server-side "not found" to type. Add a `PhotoTile` component (`onError` swaps the `<img>` for a same-footprint placeholder — `ImageOff` icon + label, `aspect-square`/rounded/border unchanged) in both `apps/web/features/booking/components/dashboard/bookings/detail/BookingDetailMain.tsx` and `apps/web/features/customer/components/my-account/BookingDetailMain.tsx` (duplicated views — both need the fix). New i18n keys `photoUnavailableLabel`/`photoUnavailableAlt` under both `dashboard.bookingDetail` and `customer.bookingDetail` namespaces, pt-BR + en. Specs for the missing-photo path in the same commit (`.spec.tsx` per repo rule).
3. **Orphan check (hotsite bucket):** verify whether removing/replacing an image in `GalleryImageManager` deletes the old GCS object. **Confirmed at `/story-discovery`, 2026-08-14: `GalleryImageManager.handleRemove()` already calls delete-from-GCS for promoted (`tenants/`) and tmp paths** — re-verify during implementation rather than assuming a gap; only file a `td/` entry if that verification finds a real hole.
4. **Transparency:** add the retention period to the tenant-facing terms/privacy documentation stub (doc-gate applies) so tenants can tell *their* customers how long photos are kept.

**Acceptance criteria:**
- [ ] Lifecycle rules visible on the uploads bucket (staging + prod) with the retention variable per env; public bucket has none
- [ ] `PhotoTile` renders the localized placeholder on image load failure in both `dashboard.bookingDetail` and `customer.bookingDetail` views (specs both locales)
- [ ] Retention value + rationale recorded in this story's discovery notes and the module README
- [ ] Orphan-deletion behavior of the public bucket verified and documented (or `td/` filed)
- [ ] Checkov clean

**Dependencies:** M17-S14 (module exists); app-side parts independently shippable post-launch

---

### M17-S46 — Cloud SQL Managed Connection Pooling (⚠️ DEFERRED OBSERVATION — high-traffic trigger only)

**Agent:** `devops` + `backend-ts`
**Complexity:** M
**Docs to load:** S13 (database module), S18 (connection-math invariant), S06 (`DB_POOL_SIZE`)

> **⚠️ This is a recorded observation, NOT a launch or early-growth task. Do not implement under the $50/mo budget (D12).**
> Verified against Google docs (2026-07-07): **MCP requires Cloud SQL Enterprise Plus edition**, which has no shared-core tiers — smallest PostgreSQL machine is a performance-optimized 2 vCPU/16GB at **~$200–300+/month per environment** in `southamerica-east1`. Enabling it "from day zero" was explicitly considered and rejected (2026-07-07): at launch traffic it adds zero capacity (the S06/S18 pool-math invariant already guarantees the connection wall is unreachable) for ~10× the total infra budget.
> **Trigger to enable (all three, roughly together):** sustained traffic where connection pressure — not CPU — is the proven bottleneck (Cloud SQL connection metrics near the flag-raised ceiling during scale-out); the business comfortably supports an Enterprise Plus-class DB spend; AND rung 2 of the ladder is exhausted: dedicated-core Enterprise tier with the `max_connections` database flag raised (RAM-bounded) + pool math re-tuned. Rung 2 is the normal growth path and does NOT require this story.

**Description:**
When the trigger above is met, move the instance to Enterprise Plus and enable **Managed Connection Pooling** — Google's built-in, fully managed PgBouncer. No VM, no sidecar, no self-hosted pooler ever (decision recorded in S13).

**Doc-verified requirements (2026-07-07 — re-verify at implementation time):**
- Enterprise Plus edition instance; new Cloud SQL network architecture; minimum maintenance version (`R20250727.00` era or later)
- **Enabling on an existing instance restarts the database** — schedule a maintenance window
- Cloud SQL Auth Proxy ≥ 2.15.2 for dev access
- Transaction-mode pooling is incompatible with session state: `SET/RESET`, `LISTEN/NOTIFY`, `PREPARE/DEALLOCATE`, session-level advisory locks; client IP tracking unsupported

**What to implement:**
1. **Terraform (`modules/database`):** `edition` + `enable_managed_connection_pooling` variables (+ pool configuration block as exposed by the provider at the time); staged rollout — staging first (temporary Enterprise Plus staging instance for the soak, then downgrade or accept cost), soak, then prod via the normal infra pipeline approval, inside a maintenance window (restart).
2. **Connection endpoint:** update backend DB env to the pooled endpoint. The **migrate job connects DIRECT (unpooled)**: DDL/migrations must not run through transaction-mode pooling.
3. **App compatibility audit (backend-ts):** grep/audit for the incompatible features listed above. Expected clean — writes go through `ITransactionManager.run()` and TypeORM defaults are compatible — but the audit is the deliverable, recorded in the PR description. Any violation found: fix the call site (root-cause rule), never disable pooling as a workaround.
4. **Re-tune the invariant:** the S18 precondition changes meaning (client connections multiplex onto few server connections) — validate against MCP's client-connection limit instead; raise `backend max_instances`/`DB_POOL_SIZE` to the new comfortable values. Update S13/S18 module READMEs **and the `tests/connection_math.tftest.hcl` cases in the same change** (the tests encode the old math and will correctly fail until rewritten).
5. **Validation:** load test (`k6`/`autocannon` burst against staging BFF) proving instance scale-out beyond the old connection ceiling with zero connection errors; before/after Cloud SQL connection metrics attached to the PR.

**Acceptance criteria:**
- [ ] Trigger conditions documented as met (metrics evidence) BEFORE any Terraform change — this story must not be started speculatively
- [ ] MCP enabled via Terraform only; no self-hosted pooler anywhere
- [ ] Migrate job verified running on a direct (unpooled) connection
- [ ] Compatibility audit documented; zero session-state violations remain
- [ ] Load test: scale-out past the previous connection ceiling with 0 connection errors; metrics attached
- [ ] S18 precondition + READMEs updated to the post-MCP math

**Dependencies:** M17-S13, M17-S18, M17-S37 (far post-launch; gated by the explicit trigger above, never by calendar)

---

### M17-S51 — LGPD data lifecycle: subject rights

**Agent:** `devops` + `backend-ts`
**Complexity:** M
**Docs to load:** S45 (photo retention), `docs/TENANT_ISOLATION_STRATEGY.md`, `docs/DATABASE_SCHEMA.md`, `docs/BUSINESS_CONTEXT.md`

**Description:**
**Found in review (2026-07-07):** S45 covers photo retention and the public/private bucket split, but three LGPD-relevant questions have no answer anywhere: what happens when a data subject (customer) requests export or deletion (an export here is a customer's own data; no tenant-level export exists, M27 decision 4), what happens to a tenant's data when they leave the platform, and how backups interact with deletion. At MVP the deliverable is **documented, executable manual processes** — not built features (automated flows would need UCs first, per the doc-first rule; note them as candidates).

**What to produce:**
1. **Data inventory (one table):** **do not build a second inventory: reuse `docs/discovery/tenant-purge/tenant-purge_DATA_MAP.md` (M27's per-context deletion map, the single data inventory) and add only what it lacks (Cloud Logging).** Personal data per context — customer rows (name, email, phone, `google_oauth_id`), booking contact fields, photos (vehicle images = personal data), loyalty history, notification logs (recipient emails), plus where each lives (Postgres tables, GCS paths, Cloud Logging). This table is the backbone of every other item.
2. **Data-subject export runbook:** parameterized SQL per context (`WHERE tenant_id = X AND customer_id = Y`) + `gsutil ls/cp` for the customer's photos → a JSON/CSV bundle. Manual, operator-executed, target ≤ 15 days (LGPD art. 19 timeline noted).
3. **Data-subject deletion runbook:** the multi-tenant subtlety documented explicitly — deletion is **per tenant-customer relationship** (same person may be a customer of other tenants; §2 invariant 5). Anonymization strategy for rows that must survive for tenant business records (completed bookings keep aggregates, contact fields nulled/hashed) vs hard-delete for the rest; photos deleted from GCS. A candidate "Customer requests data deletion" use case (a number is assigned when it is documented; UC-033 is the chatbot UC) is noted for future automation.
4. **Tenant offboarding: no runbook (owner, 2026-12-29).** M27 shipped it: UC-141, UC-147 and UC-132 (`docs/RUNBOOKS.md` § Billing). Custom hostname (S40) removal is not part of that pipeline and belongs to the story that builds custom domains.
5. **Backup interplay statement (goes into the privacy posture + tenant terms stub from S45):** deleted data persists in DB backups up to the 7-day retention (S13) and is purged automatically thereafter; backups are never selectively edited; restore procedures (S49) must re-apply any deletions executed since the backup point: after a restore, find the purged tenants in the `tenant_purge_completed` log, suspend each, wait 24 hours and run the ordinary delete again (`scripts/billing-operator.sh delete`, UC-147; `docs/RUNBOOKS.md` § Billing "Purge"); data-subject deletions keep their dated entries in the gitignored `docs/DATA_REQUESTS_LOG.md`. <!-- doc-link:example -->
6. **Log caveat:** Cloud Logging retains request logs (emails may appear in structured fields) for the configured retention — verify S05's field set doesn't log raw emails outside hashed/necessary cases; fix call sites if found (root-cause rule).

**Acceptance criteria:**
- [ ] Data inventory table complete and cross-checked against the live schema (spot-check 3 contexts)
- [ ] Data-subject export + deletion runbooks executed once against a staging throwaway tenant (evidence recorded)
- [ ] Multi-tenant deletion semantics documented (per-relationship, not per-person)
- [ ] Backup/deletion interplay statement added to the S45 terms stub
- [ ] The data-subject deletion candidate recorded as a future candidate, without a number until documented, in `.copilot/context.md` §6 "Missing UCs" (a doc-gated edit; `docs/USE_CASES.md` has no such section)
- [ ] No raw personal emails in log output (grep + spot-check; violations fixed)

**Dependencies:** M17-S45 (retention + terms stub), M17-S37 (prod exists); runbooks must exist before the second real tenant onboards

---

## Appendix — Story → old milestone traceability

| M17 | Origin | Disposition |
|---|---|---|
| S01 | new | HashiCorp skills |
| S02–S03 | new (D2/D3) | push consumption + cron |
| S04 | M14-S07 | readiness made real |
| S05 | M14-S08 | logger alignment (was mostly done) |
| S06 | new | prod env guards |
| S07–S10 | M15-S01 expanded | accounts from zero, WIF, Cloudflare, OAuth, Brevo |
| S11 | M15-S02 | fixed state layout |
| S12 | M15-S03 | connector → direct egress |
| S13 | M15-S04 | tiers per D12 |
| S14 | **new — missing in M15** | GCS buckets |
| S15 | M15-S05 | single registry (D8) |
| S16 | M15-S06 | live secret catalog |
| S17 | M15-S07 | + push/scheduler SAs |
| S18 | M15-S09 | internal backend, sidecars, ignore_changes |
| S19 | M15-S08 | generated catalog + push + DLQ |
| S20 | M16-S05 | Cloud Run Job (runner→SQL unreachable bug fixed) + prod migration script |
| S21 | M15-S10 | Scheduler → Pub/Sub (was BFF HTTP + secret) |
| S22 | new (D5) | edge ALB + Cloudflare |
| S23 | M16-S01 | 11 envs → 4, WIF |
| S24 | new | the missing Terraform pipeline |
| S25 | M16-S02 | + web build-arg handling |
| S26 | M16-S03 | same-SHA promote, one approval |
| S27 | M15-S11 | staging activation |
| S28 | M16-S06 | E2E vs staging; test-login superseded by M115 Dev Login |
| S29 | M16-S04 | ❌ cut (2026-07-20) — coverage audit found the target scenarios already tested; see story block |
| S30 | M16-S07 | minus Armor pairing; moved to Wave 0 + client-IP extraction spec (2026-07-07) |
| S31 | M16-S08 | build → audit (already implemented) |
| S32 | M16-S11 | redesigned to wrap routing payload; moved to Wave 0 (2026-07-07) |
| S33 | M14-S01/S02 | OTLP-only; manual spans deferred |
| S34 | M14-S04 + M16-S09 | compose stack/VM → collector sidecar (D9) |
| S35 | M14-S05/S06 | Grafana JSONs/Prometheus rules → Cloud Monitoring as code (core infra alerts/dashboard only; split 2026-08-08, see S54/S55) |
| S54 | M14-S05/S06 (split from S35, 2026-08-08) | business/audit log-based dashboard counters — needed new logger calls M14's plan never anticipated |
| S55 | M14-S05/S06 (split from S35, 2026-08-08) | the actual Prometheus-metrics lineage from M14-S06 — deferred until real post-launch traffic justifies the build |
| S56 | new (split from S54, 2026-08-12, cross-tool review) | split combined dashboard into Engineering + Business, plus per-tenant `dashboardFilters` drill-down on Business only — scope expanded 2026-08-13 via story-discovery |
| S36 | M15-S12 remnant | Armor reduced to origin lockdown; enabled at go-live (revised 2026-07-07) |
| S37 | M16-S10 | go-live |
| S38–S40 | new product | custom domains (UC-032 doc-first) |
| S41 | new product | hotsite edge caching |
| S42 | new | docs refresh |
| S43 | new (photo costs, 2026-07-07) | client-side compression before upload |
| S44 | new (photo costs, 2026-07-07) | public images via ALB backend bucket + Cloudflare |
| S45 | new (photo costs + LGPD, 2026-07-07) | booking-photo retention; hotsite bucket permanent |
| S46 | new (connection scaling, 2026-07-07) | Cloud SQL Managed Connection Pooling (Google-managed PgBouncer) — deferred observation; requires Enterprise Plus (~$200–300+/mo/env), high-traffic trigger only |
| S47 | new (review finding, 2026-07-07) | BFF Google ID tokens for backend Cloud Run IAM auth — blocker for S18/S27 |
| S48 | new (review finding, 2026-07-07) | supersession banners on legacy infra docs before Wave 2 |
| S49 | new (review finding, 2026-07-07) | DR runbook + staging restore drill — blocker for S37 |
| S50 | new (review finding, 2026-07-07) | access & audit governance policy, break-glass account |
| S51 | new (review finding, 2026-07-07) | LGPD lifecycle: subject rights, tenant offboarding, backup interplay |
| S52 | new (review finding, 2026-07-08) | `PlatformAdminGuard` header migration — `Authorization` collides with the `gcloud run services proxy` IAM ID token |

**Explicitly dropped:** M15-S12 Cloud IAP (D4) · M16-S06 `E2E_TEST_MODE`/`test-login` (M115-S02 Dev Login exists) · M14 Docker-Compose observability stack + M16-S09 GCE Grafana VM as launch items (D9 — remain a documented future option via collector config swap) · M16-S01 SA JSON keys (D6) · M15-S03 VPC Access connector (D7).
