# Runbooks — Ikaro

> **When to load:** an operator is rolling back a production promote, handling a staging problem, responding to a failed Terraform drift check, or running a Pub/Sub or scheduled-job procedure, correcting a tenant's timezone, or responding to a billing alert or operator billing case; why the system is built this way is in `docs/DEPLOYMENT_STRATEGY.md`.
> **Tags:** infra

Operational procedures for production incidents and controlled platform operations — what an operator actually runs, not why the system is built the way it is (that's `plan/M17-CLOUD-DEPLOY.md`).

---

## Rollback (Production Promote)

Applies when `deploy-production.yml`'s smoke stage fails, or a bad deploy is noticed shortly after a promote completes.

### Fastest path — `rollback-production.yml` (instant traffic shift)

Run `rollback-production.yml` (`workflow_dispatch`): pick a `service` (`ikaro-backend` / `ikaro-bff` / `ikaro-web` / `all-three`), leave `revision` blank. Cloud Run already keeps prior revisions after every deploy (`deploy-production.yml`'s own cleanup step retains the 5 most recent per service), so this just shifts 100% of traffic back to the previous one — a pointer change, typically seconds, no rebuild/redeploy/migrate/smoke. Same WIF-based auth as every other prod mutation, so no local `gcloud` install or auth needed — just trigger it from the Actions tab and approve, same `production` environment gate as a normal promote.

Since all three services are promoted as one same-image group (D8) but this rolls each one back to *its own* previous revision independently, using `all-three` doesn't guarantee they land back on the same original SHA — if the incident is a bad promote (not something isolated to one service) and cross-service consistency matters, prefer the thorough path below instead. For an isolated single-service issue, rolling back just that one service is exactly what this is for.

To target an exact revision instead of the automatic "previous one," pass its name (e.g. `ikaro-backend-00042-abc`) as the `revision` input — find it with:

```bash
gcloud run revisions list \
  --service=ikaro-backend \
  --project=ikaro-prod \
  --region=southamerica-east1 \
  --sort-by='~metadata.creationTimestamp' \
  --limit=5
```

### Thorough path — revert and promote forward

`deploy-production.yml` refuses any `image_sha` that staging is not currently running on all three services, so a previous SHA cannot be re-promoted once staging has moved on (a normal promote leaves staging on the promoted SHA or a newer one). Shift traffic first (above), then fix forward: revert the bad change on `main`, let `deploy-staging.yml` deploy it, and run `deploy-production.yml` (`workflow_dispatch`) with `image_sha` blank. That is a full migrate + redeploy + smoke that brings all three services to the same SHA, through the same approval gate and safety checks as any other promote. Slower than the traffic shift, but the one that guarantees cross-service consistency. The pipeline prints the previous prod SHA (`prod_current_sha`) in the `validate-and-summarize` job summary and in the `smoke` job's rollback guidance; its "re-run with the previous SHA" wording works only while staging still runs that SHA.

**If this fails with "Image not found in GAR":** the registry keeps the 10 most recent versions per image (`infra/terraform/modules/registry/main.tf`), so a long gap since the last promote combined with heavy staging activity can in principle evict the SHA you need. Fall back to the traffic-shift path above instead — it works off already-deployed Cloud Run revisions, not the registry, so it's unaffected by this.

### Migrations

Migrations follow expand/contract (repo rule): the previous code version already tolerates the new (additive) schema shape, so rolling back code without reverting schema is safe by construction — no schema action needed for a typical rollback. `migration:revert` is the documented last resort, and only when a migration itself is the root cause of the incident — never a first step.

---

## Staging

### Reach the staging web gateway

The only public staging entry is `ikaro-web`; both BFF and backend are internal-only, so any public route (`/v1/public/...`) is reached through it. Its `*.run.app` URL is a per-project hash and the deploy logs do not print it. Read it with `gcloud run services describe ikaro-web --region southamerica-east1 --project ikaro-staging --format='value(status.url)'`. A session whose `gcloud` answers `Reauthentication failed` cannot fix it non-interactively: the user runs `! gcloud auth login` in the prompt.

### Provision a tenant

Tenant provisioning is an operator-only operation and must run from the IAP-connected relay VM. The backend uses internal ingress, so a laptop, raw public `curl`, and `gcloud run services proxy` are not valid access paths.

Staging must contain synthetic/test data only. Never provision real customer data there or copy a production tenant into staging.

1. From the repository root, enable the relay for the target environment with `bash scripts/relay-vm-up.sh staging`.
2. Merge the generated infrastructure PR and dispatch the protected Foundation workflow with `apply=true`. Wait for the Foundation apply to finish.
3. Find the VM and its zone:
   ```bash
   gcloud compute instances list \
     --project=ikaro-staging \
     --filter="name=ikaro-relay-vm-staging" \
     --format="table(name,zone,status)"
   ```
4. Connect through IAP using the returned zone:
   ```bash
   gcloud compute ssh ikaro-relay-vm-staging \
     --tunnel-through-iap \
     --zone=<zone-from-the-previous-command> \
     --project=ikaro-staging
   ```
5. **The copy installed on the VM does not work today:** `/usr/local/bin/provision-tenant.sh` sources `lib/relay-auth.sh` from the folder next to it, and no Foundation root installs that file, so it stops at the `source` line before any call. Fallback: from your machine, at the repository root (step 4's session closed or in another terminal), copy the scripts with the same folder layout to your home directory on the VM, then connect again as in step 4:
   ```bash
   gcloud compute scp --recurse --tunnel-through-iap \
     --zone=<zone> --project=ikaro-staging \
     scripts/provision-tenant.sh scripts/billing-operator.sh scripts/lib \
     ikaro-relay-vm-staging:~/
   ```
   Inside the VM, run the copied script:
   ```bash
   bash ~/provision-tenant.sh \
     "<tenant-name>" "<slug>" "<admin-email>" "BR" "America/Sao_Paulo" \
     --tax-id "<cpf-cnpj-or-ein>"
   ```
   The script first reserves an `OPERATOR` Billing registration (`POST /internal/billing/registrations`) and passes the returned `registrationId` to the tenant call. Optional flags, after the positionals: `--tax-id <cpf|cnpj|ein>` (the operator is trusted, so it is never required; without it the manager types the tax id in the billing page and the Brazilian charge is held until then) and `--exempt` (free access: an `ACTIVE`, exempt subscription instead of the trial). The script checks its own arguments before any call. Every run reserves its own registration, taken from Billing's response, so the id is valid by construction; if the tenant call is refused with an HTTP 4xx the script releases the registration it reserved and you can run it again; after a timeout, a network error or a 5xx it does not (the tenant may have committed, so check before running it again), and the abandoned `RESERVED` registration is harmless and is released by the one-hour sweep (M26-S08).
   The Foundation roots do **not** yet pass `billing-operator.sh` (with its `lib/relay-auth.sh`), the operator script of § Billing → Operator cases, to the VM through the module's `additional_scripts`: that wiring is carried to M26-S43's live-verification pass (M26-S24 shipped without it), so until it is applied only `provision-tenant.sh` is installed (and it cannot run without that library: use the fallback above), and once it is, `billing-operator.sh` is at `/usr/local/bin/billing-operator.sh`. The startup script that installs them runs at every boot: a VM without a script it should have (`ls /usr/local/bin`) means the Foundation wiring is not applied yet or the startup failed, so check the wiring first, then read `sudo journalctl -u google-startup-scripts.service`.
   The script is designed to obtain the Cloud Run identity token and read both `platform-admin-key` and `internal-api-key` from Secret Manager. Until the TD32 live self-fetch check is completed, treat successful reads as a preflight requirement and stop if either lookup fails; no manual secret export should be needed for the supported flow.
6. Confirm the command returns HTTP `201` with a `tenantId`. The initial manager staff row, default templates, and invitation email are asynchronous; verify them from the application and logs after the request succeeds.
7. When the operation is complete, run `bash scripts/relay-vm-down.sh staging`, merge the generated PR, and apply Foundation again. Verify that the relay instance is absent.

The production version follows the same flow with `prod` and `ikaro-prod`; the script discovers the production project and `ikaro-backend` URL from the relay VM's metadata/API access, so it must not be run with staging overrides. Keep the relay VM on-demand; it is not intended to run continuously.

### Dev Login data rule (compensating control)

`ENABLE_DEV_AUTH=true` is enabled on staging's public `*.run.app` URL (`APP_ENV=staging` is what makes it legal — M17-S06; the BFF refuses to start with it under `APP_ENV=production`). Since staging has no edge/Cloudflare/LB in front of it (D5), this is a real authentication bypass for anyone who discovers the URL — accepted **only** under one rule:

**Staging holds synthetic/test data exclusively. Never real customer data, never a copy of prod.**

No exceptions. If a test ever needs staging data to more closely resemble production, populate it with fabricated data matching that shape — never restore or copy a real customer/tenant dataset into staging.

### Debugging a permission-denied-shaped 500 (DB grants)

Recipe from a real incident (M17-S27, 2026-07-24): a tenant hotsite manifest lookup 500'd in staging; root cause was `apps/backend`'s app-runtime role (`ikaro`) silently having zero schema privileges, because the bootstrap migrations' role-name check (`rolname = 'ikaro_app'`) didn't match the role that actually exists in that environment (`ikaro`).

1. **Triage where the failure actually is.** If web shows a generic/opaque error page instead of the app's own expected error (e.g. a "tenant not found" page), the failure happened upstream — in the BFF or backend — not in web's own render logic. Go straight to backend/BFF logs; don't debug it as a frontend bug.
2. **`permission denied for schema X` / `permission denied for relation X`** in this codebase almost always means the two-role DDL/DML split (`ikaro_migrator` vs `ikaro`, see `docker/init-db.sh` and the `db-migrator-password` entry in `infra/terraform/modules/secrets/main.tf`) is broken for that environment — not a query/logic bug. Check whether the app's actual DB role name matches what `BootstrapSchemas1700000000000`/`AddSharedSchema1748400000005` check for, and whether that matches the environment's Terraform `db_user` value.
3. **`ALTER DEFAULT PRIVILEGES` (what those two migrations use to grant DML) is prospective-only** — it never retroactively grants on tables that already exist at the time it runs. Fixing a role-name mismatch and simply re-running those two migrations against an already-migrated environment does nothing for tables created by migrations that ran in between; the app will just fail on the next schema/relation instead.
4. **Remediation, pre-production only:** a full schema reset + full migration replay makes the fix retroactive without a special repair migration, since every table gets created after its schema's (now-correct) default-privilege rule is set:
   ```sql
   DROP SCHEMA IF EXISTS "billing" CASCADE;
   DROP SCHEMA IF EXISTS "shared" CASCADE;
   DROP SCHEMA IF EXISTS "notification" CASCADE;
   DROP SCHEMA IF EXISTS "loyalty" CASCADE;
   DROP SCHEMA IF EXISTS "booking" CASCADE;
   DROP SCHEMA IF EXISTS "staff" CASCADE;
   DROP SCHEMA IF EXISTS "customer" CASCADE;
   DROP SCHEMA IF EXISTS "platform" CASCADE;
   DELETE FROM public.migrations;
   ```
   The list is every schema the migrations create (`BootstrapSchemas1700000000000`: the six context schemas; `AddSharedSchema1748400000005`: `shared`; `CreateBillingSchema1748500000039`: `billing`) — extend it, and the verification query in step 6, when a migration creates another schema.
   Then run `gcloud run jobs execute ikaro-migrate --project=<project> --region=<region> --wait`. This is safe only pre-production and only for the one environment that ran the broken version — see the migration-history exception in `docs/DEFINITION_OF_DONE.md` § Migration history — pre-production exception for why this specific combination doesn't violate "never edit an applied migration."
5. **Staging DB write access is Cloud SQL Studio** (no direct network path, TD32; for read-only queries the relay VM port-forward also works, `infra/terraform/modules/relay-vm/README.md` § Option A, without the `billing` schema) — authenticate as `ikaro_migrator` via built-in auth (Secret Manager: `db-migrator-password`), not your personal IAM login, which has no object-level grants (TD32).
6. **Verify a reset actually took effect — don't trust "it's done."** The first attempt in the real incident silently failed to apply. Query directly:
   ```sql
   SELECT count(*) FROM public.migrations;
   SELECT nspname FROM pg_namespace WHERE nspname IN ('platform','customer','staff','booking','loyalty','notification','shared','billing');
   ```
7. **Verify a migrate-job replay actually ran fresh**, not a no-op, by reading its own execution logs: `"N migrations are new migrations must be executed"` means it replayed; `"No migrations are pending"` means nothing happened and the reset didn't take.

## Hotsite template catalogue

The hotsite template images are shared, immutable objects in the public bucket (`ikaro-public-<env>`, prefix `shared/hotsite-templates/`). They are delivered by the deploy pipelines, with no manual bucket step. The maintainer guide (adding a template, shipping a new version, the tools) is `packages/hotsite-templates/README.md`; this section is the production-facing part.

### Releasing a template or a new version

1. Run the package's `build-assets` for the template (writes `assets/<id>/v<n>/` and extends `asset-manifest.json`; existing entries must stay byte-identical).
2. Add or change the definition and its two copy files, register the id (`CATALOGUE_TEMPLATE_IDS`, `HOTSITE_TEMPLATE_IDS`, both `web.json` files). The package tests are the gate: `pnpm --filter @ikaro/hotsite-templates test` runs in the pre-push `ci:fast` and again, with coverage, in the PR's SonarCloud job.
3. Open a PR that touches `packages/**` and locale keys only (no infrastructure). On merge, the staging deploy's sync step uploads the new objects **first**, then deploys the backend that references them. Promote to production with the usual promote workflow: its sync step uploads to the production bucket first.
4. To change an existing template, **never edit a released file**: add `v<n+1>` assets, bump the definition's `version`, leave every older asset in place (tenants that applied an earlier version still reference those paths).

### Verifying a release

Each deploy job runs `sync-hotsite-template-assets` and then `--verify`, which fetches every path in `asset-manifest.json` anonymously over `https://storage.googleapis.com/ikaro-public-<env>/<key>` and requires HTTP 200, `Content-Type: image/webp`, `Cache-Control` containing `immutable` and a matching hash. A green deploy job is the verification. By hand (read-only, no credentials):

```bash
curl -sI https://storage.googleapis.com/ikaro-public-staging/shared/hotsite-templates/casa47/v1/hero.webp | head -5
```

### When the sync step fails

| Message | Meaning | Action |
|---|---|---|
| `<key> already exists with different content: a changed image must ship as a new v<n>` | a released file was edited, or someone put a different object under a released key | Do not overwrite. Restore the file in the PR to its released bytes and ship the change as a new `v<n>`; if the *bucket* object is the wrong one, treat it as an incident (the deployer cannot overwrite it by design) |
| `403` on the upload | the deployer's conditional `objectCreator` grant is missing or does not cover the prefix | The grant is Foundation's (`static-resource-iam`): check `gcloud storage buckets get-iam-policy gs://ikaro-public-<env>` for the conditional `roles/storage.objectCreator` binding, and whether Foundation was applied after the grant merged |
| `verify failed:` with a list | an object is missing, served with the wrong type or cache header, or its content differs | Re-run the job (the sync is idempotent); if it persists, compare the object with the manifest entry |
| `the committed file does not match asset-manifest.json` | the repository is inconsistent (the package tests would also have failed) | Fix the PR; never regenerate a released entry |
| `the deployer was able to overwrite a released object; IAM is too broad` | the staging immutability check succeeded where a `403` was required | Stop. The grant has widened (a role other than the conditional `objectCreator`); find the binding and remove it before any further deploy |

Because assets are only ever added, a rollback (re-running a previous SHA) re-runs the sync as a no-op, and an old release never needs a catalogue object removed.

## Terraform pipeline

### A Terraform drift check failed

`infra-deploy.yml` runs the read-only `drift-staging` and `drift-prod` jobs every Monday 09:30 UTC (as `tf-planner`), and on demand with `workflow_dispatch` left at `verify_normal_deployer_environment=none`. Open the failed job; the first failing step names the cause. Never "fix" drift with a manual `terraform apply` (`infra/terraform/README.md` § Running locally).

1. **`Verify normal deployer boundary (TD34, …)`** prints named `PASS` / `FAIL` lines. A `FAIL` means `ikaro-tf-deployer` does not hold exactly its approved `tfNormalInfrastructureDeployer` project role (unconditional) and exactly one unconditional `serviceAccountUser` (actAs) on each of the five runtime service accounts (an extra or a missing binding both fail), or has any access to the Foundation service account. That boundary is Foundation-owned: remove the extra grant, restore the missing one, or change it through a Foundation PR and a `foundation-deploy.yml` `apply=true` run. Do not loosen the check to turn it green.
2. **`terraform plan -detailed-exitcode`**: exit 2 means live infrastructure differs from the configuration (real drift, the plan is in the log); exit 1 means the plan itself errored. Either revert the out-of-band change, or codify it in a normal Terraform PR so the next merge's apply does not silently undo it.
3. **prod only: `Verify state bucket security (TD27)`** runs even when the plan step failed. A `FAIL` line names the `ikaro-tfstate` setting or IAM binding that no longer matches `infra/terraform/state-bucket-expected-config.json`; restore the bucket, or update that file in a reviewed PR if the change was deliberate.

After remediation, re-dispatch `infra-deploy.yml` from `main` (default input) to confirm both drift jobs are green.

## Pub/Sub and scheduled jobs

Naming (from `infra/terraform/modules/pubsub` and `modules/scheduler`): a topic is `ikaro-<topic>`, each consumer's push subscription is `ikaro-<topic>-<consumer>`, its dead-letter topic is `ikaro-<topic>-<consumer>-dlq` and the operator pull subscription on it is `ikaro-<topic>-<consumer>-dlq-inspect`. Cloud Scheduler jobs are `ikaro-cron-*`. The authoritative topic and consumer list is `infra/terraform/pubsub-catalog.json`.

### A scheduled job did not run

1. List the jobs and their last attempt: `gcloud scheduler jobs list --project=<project> --location=<region>` (the `ikaro-cron-*` jobs; one per `cron-*` topic, defined in `modules/scheduler`'s `locals.jobs`).
2. Fire one manually: `gcloud scheduler jobs run ikaro-cron-reminders --project=<project> --location=<region>`. The `POST /cron/*` routes on the backend are the **local/manual dev path only** (`InternalApiGuard`); in staging and production use the Scheduler job, not the route.
3. A tick fans out to every consumer of its topic — `cron-reminders` (every 30 min) drives seven: `booking-reminder`, `booking-admin-schedule-reminder`, `availability-alert-expiry`, `availability-alert-sweep`, `recurring-schedule-approval-expiry`, `recurring-schedule-renewal-reminder` and `booking-hold-expiry`. You cannot trigger one consumer alone; each is idempotent (inbox claim), so re-running a tick is safe.
4. The Billing triggers (`cron-billing-*`, see § Billing; declared as Scheduler jobs, paused in production until launch) follow the same rule: fire the Scheduler job `ikaro-cron-billing-<name>`, never the `/cron/billing-*` route, outside local development.
5. Some consumers only act inside a tenant-local window (the availability-alert sweep runs 06:30–06:59 tenant time — `docs/BUSINESS_LOGIC_REFERENCE.md`), so a manual tick outside the window correctly does nothing.

### The loyalty expiry sweep keeps failing, or needs a full rescan

The daily `cron-loyalty-expiry` sweep (consumer `loyalty-expire-points`) processes each customer in its own transaction and moves its watermark (`loyalty.expiry_sweep_state`, one row for `loyalty-expiry-sweep`) only after every customer succeeded.

1. A failing customer is logged as `ExpirePointsJob failed for a customer — the run will be retried` with its `tenantId` and `customerId`; the run then fails once, so the message is redelivered and the next night re-reads the same slice. The other customers are expired normally, and entries already processed are skipped.
2. A run that fails before any customer is processed with a purge-list read error (the sweep reads `TenantAccessPort.listPurgingTenantIds()` first and fails closed, so it never expires points of a tenant being erased) is redelivered by the trigger: check that Billing's database is reachable, nothing else needs doing. A purging tenant's entries are skipped on purpose and logged as `job_skipped_purge`.
3. To force one full rescan (for example after a bad backfill), delete the row: `DELETE FROM loyalty.expiry_sweep_state WHERE job_name = 'loyalty-expiry-sweep'`. The next run reads every unprocessed entry once, which is slower but safe because `loyalty.balance_expiry_log` keeps it from expiring anything twice (`docs/DATABASE_SCHEMA.md`).
4. A `Points discount exceeded the balance: settled what the balance covered` warning is not a failure of this sweep: a booking was completed with a points discount and the balance had dropped before the loyalty side processed it, so the redemption recorded the points that were left and the difference was absorbed (`docs/BUSINESS_LOGIC_REFERENCE.md`, the Loyalty earn and settle section). It is expected to be rare; a burst of them is worth a look.

### A message landed in a dead-letter topic

Push subscriptions retry with backoff (10 s → 600 s) and dead-letter after 5 delivery attempts; messages are kept 7 days. DLQs are alert-only — application code never reads them.

1. Inspect without consuming for good: `gcloud pubsub subscriptions pull ikaro-<topic>-<consumer>-dlq-inspect --project=<project> --limit=5` (add `--auto-ack` only when you are done with the message).
2. Find the failing handler's log by `correlationId` / `eventId` in Cloud Logging, fix the cause, then redeliver by re-publishing the message body to the original topic with the attributes the publisher sets: `gcloud pubsub topics publish ikaro-<topic> --message='<body from the DLQ message>' --attribute=eventName=<topic>,tenantId=<tenant uuid>` (`publish()` in `gcp-pubsub-event-bus.adapter.ts` also forwards trace-context attributes, which a manual replay can omit). Consumers dedupe on `eventId` via `shared.inbox`: a replay of an event whose first attempt actually succeeded is a no-op, and one whose attempt failed is retried. A subscription that declares `skipWhenPurging` (19 handlers at 2026-12-29; `grep -rn "skipWhenPurging: true" apps/backend/src` lists them; the gate is described in `docs/ENGINEERING_RULES_SHARED.md` § Tenant access enforcement) fails closed: when Billing's access read fails or answers `degraded` the message is nacked, and five failed attempts land it here. After the cause is fixed, replay it as above; if the tenant has a purge requested by then, the gate acknowledges and drops it (`late_event_skipped_purge`), which is the intended outcome.

### A new topic is not receiving / delivering

A new Pub/Sub topic is not publishable until the Foundation workflow has been applied (`apply=true`, manual, from `main`) — no CI check notices when that step is skipped. Verify with `gcloud pubsub topics get-iam-policy ikaro-<topic> --project=<project>` that the publisher and subscriber grants exist; mechanics and the PR-splitting rules are in `infra/terraform/README.md` (§ Gotchas and the "Adding..." table).

---

### Simulate an incident (verify alerts)

Validated procedure from M17-S35's live acceptance-criteria run against real staging (2026-08-09) — use this whenever a story adds/changes an alert policy in `infra/terraform/modules/monitoring` and needs live proof it actually fires, not just a clean `terraform apply`.

1. **Don't try to fail the backend via a bad Cloud Run revision.** Two techniques were tried and both hit the same real guardrail: Cloud Run refuses to route traffic to any revision failing its own startup probe, whether via `gcloud run deploy` or `gcloud run services update-traffic` — there is no bypass flag. See `infra/terraform/README.md`'s Gotchas section for the full writeup.
2. **Don't try to fail the backend via revoking its Cloud SQL IAM role either.** Also tried; existing/cached DB connections and pools can keep working for an unpredictable time after the IAM grant is pulled, since removing a grant doesn't tear down live sessions — too slow and non-deterministic for a verification window.
3. **Stop the Cloud SQL instance directly instead** — immediate, unambiguous, every connection attempt fails at once:
   ```bash
   gcloud sql instances patch <instance-name> --project=<project> --activation-policy=NEVER
   ```
   (or via the console: SQL → instance → Stop.) This single action was enough to trip uptime-failure, error-burst, p99-latency, and 5xx-rate alerts together, plus organically produce failed Pub/Sub deliveries that tripped the DLQ alert — no separate poison-message step was needed.
4. **Watch for the alert emails**, not just the Cloud Monitoring console — email is the actual notification channel configured in `main.tf`, and confirming delivery is part of what the AC is verifying.
5. **Restart the instance and confirm it, don't assume the `state` field is enough:**
   ```bash
   gcloud sql instances patch <instance-name> --project=<project> --activation-policy=ALWAYS
   gcloud sql operations list --instance=<instance-name> --project=<project> --limit=5
   ```
   `state: RUNNABLE` on the instance flips almost immediately, but the actual `UPDATE` operation can stay `RUNNING` for 10+ minutes after — the backend will keep failing health checks until the operation itself finishes, not just the instance state. Poll `operations list`, not `instances describe`, to know when it's really done.
6. **If a bad revision was deployed as part of diagnosis and needs to be cleanly replaced, redeploy with explicit empty overrides** — `gcloud run deploy` without `--command`/`--args` inherits the *previous* revision's command/args override rather than resetting to the image's real entrypoint:
   ```bash
   gcloud run deploy <service> --image=<real-image> --command="" --args="" ...
   ```
   If the service-level `status.conditions` still shows the old failure text after the new revision is healthy, check the revision's own conditions directly (`gcloud run revisions describe <revision>`) and force traffic with `gcloud run services update-traffic --to-latest` rather than trusting the service-level aggregate.
7. **Drain the DLQ once done** — don't leave real failed messages sitting there or the alert stays open:
   ```bash
   gcloud pubsub subscriptions pull <dlq-inspect-subscription> --project=<project> --auto-ack --limit=<n>
   ```

8. **Billing alerts (M26-S36): produce the failure through the fake provider, never by stopping Cloud SQL** (that trips unrelated alerts). A staging subscription created before M26-S37 keeps `BRL_FAKE`, and `simulate` works only on `*_FAKE` keys; one created since uses `BRL_ASAAS_SANDBOX` (the real Asaas sandbox), so drill the alerts on a `BRL_FAKE` one. The staging BFF is internal-ingress only, so the replay needs the relay VM (`scripts/relay-vm-up.sh` before, `scripts/relay-vm-down.sh` after; § Staging). (a) *Webhook failure:* the `401` leg is checkable on staging: send a burst of `POST`s from anywhere (the web gateway is public, so this leg needs no relay VM) to the staging web path `/v1/public/billing/webhooks/asaas` with a wrong `asaas-access-token` (the route answers `401`; 8 such requests were logged `401` and counted nothing, M26-S36, 2026-12-12) and confirm the alert does **not** fire. The failure leg (three non-2xx other than `401` in 15 minutes, or any `5xx`) has **no supported staging trigger today**: `simulate` with `failure: PROVIDER_5XX` (§ Billing, **Simulate a provider event**) arms a one-shot failure and delivers the event in the same request, so its own re-read consumes it and `simulate` answers `PROVIDER_ERROR`; a separate `POST` to the webhook route never meets it. Until a supported way to hold a failure armed for an HTTP request exists, that leg is proven by the unit and terraform tests, as step (d) allows, and the PR says so. (b) *Missing template:* trigger one `billing_template_missing` (a throwaway locale or template key) and confirm the alert. (c) *Reconcile failing, job did not run and freeze active:* pause the staging reconcile job (`gcloud scheduler jobs pause ikaro-cron-billing-reconcile --location=<region>`) past its window and confirm the alerts; the freeze is global per provider, so do this on staging only, then `gcloud scheduler jobs resume` it and confirm the alerts recover. (d) *Drift, creation stuck, missing subscription, dispute opened:* trigger each once through the fake and `simulate` (a drifted charge with `DELAYED`, a held creation with `PROVIDER_5XX`, a subscription row deleted before self-heal, `CHARGEBACK_OPENED`), or state in the PR that the alert is proven by the unit and terraform tests only. (e) Confirm every new metric is queryable (`gcloud logging metrics list`) and that the runbook link in each alert body resolves to its `####` heading. A new log-based metric can take up to 10 minutes to become queryable.

## Correct a tenant's timezone (operator)

A tenant's timezone is set at signup and a manager can never change it (`PATCH /tenants/settings` answers `422 PLATFORM_TENANT_TIMEZONE_IMMUTABLE`, and the dashboard shows it read-only). A correction is a rare operator action, because two things hold the zone and must never disagree: `platform.tenants.settings.businessHours.timezone` and `billing.subscriptions.timezone` (a snapshot copied at provisioning, immutable by design: `docs/discovery/tenant-billing/tenant-billing.md` decision 47). Billing's dates are in the subscription's zone and Booking compares them at the tenant's, so a mismatch silently shifts the `bookableUntil` cap and every Billing date. The correction changes **four things in one transaction**: the tenant's zone, the subscription's zone, `trial_ends_at` (an instant, the old zone's local midnight, so it is recomputed from `next_due_date` in the new zone; changing only the two zone values leaves it on the previous local day) and the `subscription_items` rows that start at the old `trial_ends_at`. `next_due_date` and `anchor_day` are local dates and stay. *Who:* operator, with a second person reading the statement and the output before it runs. Use the database access of any reviewed one-off write (staging: Cloud SQL Studio as `ikaro_migrator`, § Staging).

**Supported case only.** The tenant has a `TRIALING` subscription with no charge, and no bookings, recurring schedules, availability alerts, schedule closures or openings: it signed up and has not started operating. Data written under the old zone keeps its old local meaning and the runbook does not rewrite it. For any other tenant, **stop and decide with the owner**; the statement below refuses it (`STOP: …`) and changes nothing.

1. **Drift check (read-only; run it once on staging and production after TD61 ships, and any time a tenant's zone is in doubt).** Any row is a tenant edited before the guard, or by a past manual change:
   ```sql
   SELECT t.id, t.slug, s.status,
          t.settings->'businessHours'->>'timezone' AS tenant_timezone,
          s.timezone AS subscription_timezone
     FROM platform.tenants t
     JOIN billing.subscriptions s ON s.tenant_id = t.id
    WHERE s.timezone IS DISTINCT FROM t.settings->'businessHours'->>'timezone'
    ORDER BY t.slug;
   ```
2. **Correct.** Put the tenant's id and the correct IANA zone in the two `DECLARE` lines and run the block as is (it is one transaction: a `STOP:` leaves nothing changed):
   ```sql
   DO $$
   DECLARE
     v_tenant_id uuid := '<tenant-id>';
     v_new_tz    text := '<IANA zone, e.g. America/Manaus>';
     v_next_due  date;
     v_old_end   timestamptz;
     v_new_end   timestamptz;
   BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = v_new_tz) THEN
       RAISE EXCEPTION 'STOP: % is not an IANA zone', v_new_tz;
     END IF;

     SELECT next_due_date, trial_ends_at INTO v_next_due, v_old_end
       FROM billing.subscriptions
      WHERE tenant_id = v_tenant_id AND status = 'TRIALING' AND trial_ends_at IS NOT NULL
        FOR UPDATE;
     IF NOT FOUND THEN
       RAISE EXCEPTION 'STOP: the tenant has no TRIALING subscription; decide with the owner';
     END IF;

     IF EXISTS (SELECT 1 FROM billing.charges WHERE tenant_id = v_tenant_id)
        OR EXISTS (SELECT 1 FROM booking.bookings WHERE tenant_id = v_tenant_id)
        OR EXISTS (SELECT 1 FROM booking.recurring_booking_schedules WHERE tenant_id = v_tenant_id)
        OR EXISTS (SELECT 1 FROM booking.availability_alerts WHERE tenant_id = v_tenant_id)
        OR EXISTS (SELECT 1 FROM booking.schedule_closures WHERE tenant_id = v_tenant_id)
        OR EXISTS (SELECT 1 FROM booking.schedule_openings WHERE tenant_id = v_tenant_id) THEN
       RAISE EXCEPTION 'STOP: the tenant already has charges or tenant-local data; decide with the owner';
     END IF;

     v_new_end := v_next_due::timestamp AT TIME ZONE v_new_tz;  -- the local midnight closing day 14

     UPDATE platform.tenants
        SET settings = jsonb_set(settings, '{businessHours,timezone}', to_jsonb(v_new_tz)),
            updated_at = now()
      WHERE id = v_tenant_id;
     UPDATE billing.subscriptions
        SET timezone = v_new_tz, trial_ends_at = v_new_end, version = version + 1, updated_at = now()
      WHERE tenant_id = v_tenant_id;
     UPDATE billing.subscription_items
        SET starts_at = v_new_end
      WHERE tenant_id = v_tenant_id AND starts_at = v_old_end;
   END $$;
   ```
3. **Wait about 60 seconds.** There is no cache eviction an operator can run: the tenant read cache is in-process with a 60 s TTL (`CachingTenantRepository`), so each backend instance serves the old zone until its entry expires. The hotsite and booking manifests and the access answer are cached up to 300 s, so a display value can lag that long.
4. **Verify.** One row, `tenant_tz = subscription_tz`, `trial_end_is_local_midnight = t` and `items_at_trial_end = items_total` (five rows for a default trial):
   ```sql
   SELECT t.slug,
          t.settings->'businessHours'->>'timezone' AS tenant_tz,
          s.timezone AS subscription_tz,
          s.trial_ends_at,
          s.next_due_date,
          s.trial_ends_at = (s.next_due_date::timestamp AT TIME ZONE s.timezone) AS trial_end_is_local_midnight,
          (SELECT count(*) FROM billing.subscription_items i
            WHERE i.tenant_id = s.tenant_id AND i.starts_at = s.trial_ends_at) AS items_at_trial_end,
          (SELECT count(*) FROM billing.subscription_items i
            WHERE i.tenant_id = s.tenant_id) AS items_total
     FROM platform.tenants t JOIN billing.subscriptions s ON s.tenant_id = t.id
    WHERE t.id = '<tenant-id>';
   ```
   Then re-run the drift check: the tenant must no longer appear.

If this ever stops being rare, `/create-story` adds an operator endpoint that updates both through an event, and this runbook is retired (TD61).

## Billing

> **PARTLY BUILT** (Billing milestone M26; M26-S36 made this section as-built and renamed its heading, so every `§ Billing` pointer follows). *Built (static check of the code and Terraform at this writing, not a live-state check):* the seven `POST /cron/billing-*` trigger routes (`apps/backend/src/contexts/billing/infrastructure/controllers/cron-billing.controller.ts`: `issue-charges`, `status-sweep`, `reconcile`, `self-heal`, `reminders`, `provider-events-purge`, and, M27-S23, `tenant-purge`); the seven `ikaro-cron-billing-*` Cloud Scheduler jobs declared in `modules/scheduler` and, in the production root (`infra/terraform/envs/prod/main.tf`), listed in `paused_job_keys` (`modules/scheduler/main.tf` creates a job in that list with `paused = true`, so the declaration says they should exist but not fire; that they exist and are paused in production has not been verified live, except the purge sweep job, seen `PAUSED` on 2026-12-29); the daily purge sweep (M27-S23) is in the production list too and is not paused in staging; the provider webhook, the manager read and payment routes, the non-production dev-clock routes (`/internal/dev/clock*`, M25-S12) behind the "Dev clock" entry, and the operator routes (`suspend`, `unsuspend`, `grace`, `exempt`, the investigation list; M25-S15b) behind `scripts/billing-operator.sh` in "Operator cases". The billing log lines the alerts and the KPIs read (`billing_<job>_run` for each of the seven jobs, `billing_charge_paid`, `billing_kpi_daily`, `billing_dispute_opened`, `billing_suspension_freeze`, `billing_provider_health`, M26-S36: `docs/OBSERVABILITY_STRATEGY.md` § 5). *Built and applied (staging and production, 2026-12-12), partly proven live:* the billing alert policies, their log-based metrics and the Billing dashboard (M26-S36, `modules/monitoring`'s `billing_alerts.tf`): each alert body links its own entry below. Live so far: the metrics and the 14 policies exist, the dashboard renders its 7 tiles (M27-S23 adds five metrics, five policies and three purge tiles, applied after its merge), every runbook link resolves, a burst of `401`s stays silent, an alert opens on a series that has never reported and closes on its first data point, and a paused reconcile job opens "did not run" after 2 h and "reconcile failing" after 3 h, both closing about 5 minutes after it runs again. The alerts not yet triggered once on staging (§ Simulate an incident, step 8) are listed in the M26-S36 story. *Built, M27-S23 (applied after the merge; empty scheduled runs of the purge sweep observed in staging on 2026-12-27 to 29, erasure through hand-started runs proven on 2026-12-29 (M27-S25b); a scheduled run selecting a tenant and the new alerts not yet proven live):* the purge sweep's trigger route, its scheduler job (not paused), the four operational purge alerts, its did-not-run alert and three dashboard tiles, with the **Purge** entries below. The manual dashboard delete was proven live in staging on 2026-12-29 (M27-S25, record under **Purge**). *Read-only check, 2026-12-29:* staging has all seven billing scheduler jobs enabled and 19 billing alert policies enabled (14 from M26-S36 plus the four purge signals and the purge did-not-run alert); production has the same 19 policies, its seven billing jobs `PAUSED`, and the six policies that depend on a paused job disabled (the five *did not run* alerts and **reconcile failing**). Existence and state only: no alert was triggered by this check. *Still planned:* the launch live-verification (M26-S39: observing real scheduler runs and enabling the paused production jobs; M26-S43: the relay-VM operator checks). Billing is **operator-free by default** — the provider, the system and the tenant own every situation first; a runbook below applies only after the automatic response failed (an alert names its runbook) or for the few mapped operator cases. Contracts: `docs/API_CONTRACTS.md` § Billing — Provider Webhooks and Internal API; the billing job names and schedules are in § Billing cron triggers (UC-113, UC-115, UC-116, UC-132, UC-139, UC-140) of the same doc. Each entry: symptom · check · action · who.

### Alert runbooks

Each entry below is its own heading, so an alert body links to the exact entry (`https://github.com/lmmoreira/ikaro/blob/main/docs/RUNBOOKS.md#<heading-slug>`). A billing alert names these entries: **Webhook**, **Reconcile failing**, **Reconcile truncated**, **Drift**, **Charge creation**, **Provisioned but no subscription**, **Suspension freeze active**, **Billing email not received**, **Dispute opened**, **Billing job did not run** and the four purge signals (**Purge job failed or stalled**, **Purge provider incomplete**, **Payment during a purge**, **Purge warning email failed**); the rest are reference entries.

#### Webhook

*Symptom:* the alert fires on three or more failures (any non-2xx other than `401`) within 15 min, or on any `5xx`, on the webhook route (a BFF `401` — wrong or rotated token, scanners — is excluded: it never pages), or when the provider's webhook queue is paused and no delivery has succeeded since it was re-enabled (`billing_provider_health` with `webhookAlert: "RAISED"`, logged on every hourly self-heal run until a delivery succeeds). *Check:* the provider dashboard for the queue state; the `ikaro-web` Cloud Run request log for the webhook route (`httpRequest.requestUrl` ending `/v1/public/billing/webhooks/asaas`, with its `httpRequest.status`: the provider calls the web gateway and the BFF logs nothing per request), then the backend log for the failing cause. *Action:* fix the failing cause, re-enable the queue (Asaas documents a pause after 15 consecutive failures, not reproduced in the sandbox; events are kept 14 days) and confirm in the provider's webhook log that a new delivery returned `200` (reactivating without fixing the cause pauses it again), then fire the reconcile job (`gcloud scheduler jobs run ikaro-cron-billing-reconcile`, see § A scheduled job did not run) so no event is lost. *To simulate it* (§ Simulate an incident): send an authenticated webhook request the backend cannot process so it answers `5xx`, and a burst of wrong-token requests as the negative check that `401` does not page. *Who:* on-call developer.

#### Reconcile failing

*Symptom:* no successful `billing_reconcile_run` in 3 h (the job is hourly, so three missed or failed runs; a run succeeds when its `failures` field is `0`, whatever its scope: `failures` counts every failure that fails the run, including a provider account whose pass could not be recorded, which `failed` and `selectionFailed` do not count). While the reconcile job is in the environment's paused-job list (production until M26-S39) this alert is disabled, like the *did not run* alerts: a paused-by-design job never pages. *Check:* the run lines (`failures`, `failed`, `selectionFailed`, `truncated`) and the `billing_reconcile_failed` error lines naming the charge or the selection; whether the scheduler job ran (§ A scheduled job did not run). *Action:* fix the cause (a provider outage or credentials: see **Provider incident**), then fire the job (`gcloud scheduler jobs run ikaro-cron-billing-reconcile --location=<region>`); one successful run recovers the alert. The 24 h-without-a-success leg is **Suspension freeze active**, not a second policy. *Who:* on-call developer.

#### Reconcile truncated

*Symptom:* `billing_reconcile_run` with `truncated = true` in three or more runs within 3 h: the set to read keeps outgrowing `RECONCILE_RUN_LIMIT` or `RECONCILE_RUN_BUDGET_MS`. A truncated run advances nothing and there is no cursor between runs, so the freeze starts at 24 h without a complete pass. *Check:* the run line's `checked` and the number of open charges. *Action:* this is the signal that a cursor must be added (M26-S07 decision (2)): open a tech-debt story; meanwhile read whether the provider is slow (the run budget) or the set is large (the run limit). *Who:* developer.

#### Drift

*Symptom:* any charge differs between Ikaro and the provider in a daily (`scope = FULL`) reconcile pass (a `billing_reconcile_drift` line with `origin: "RECONCILE_FULL"`, a warning), or more than 5 differ in one run (critical); a difference reconcile cannot correct (a provider-cancelled charge still open locally) is logged as `billing_reconcile_drift_unapplied` and counts too, and it needs a person: cancel or settle the charge. Only the differences the daily pass finds count (`origin: "RECONCILE_FULL"`): the hourly at-risk pass applying a payment whose webhook was missed (`RECONCILE_AT_RISK`) is the automatic response working, and one the manager's return from the hosted page applied before its webhook (`REFRESH`) is normal; neither pages. *Check:* the reconcile log for the differing charge ids. *Action:* reconcile already corrected them; investigate the missed event (webhook gap, out-of-order handling) and fix the root cause. *Who:* developer.

#### Charge creation

*Symptom:* the alert fires when a creation attempt fails for the third time (`billing_charge_creation_failed` with `attempts` of 3 or more; the retry runs once a day in the issue job, so that is three days; a charge held for lack of a billing identity makes no attempt and never trips it). *Check:* the charge's `provider_creation_attempts` and last error (invalid customer data, provider outage, missing identity). *Action:* resolve the cause (the issuing job retries on its own and resumes automatically once the manager's identity is saved); never insert a duplicate period charge by hand. *Who:* developer.

#### Ambiguous creation

*(TD64)* *Symptom:* `billing_ambiguous_creation_unresolved` at `error`: a charge cancelled while its provider creation call was in flight (`CANCELED`, `provider_creation_status = PENDING`, no `provider_charge_id`) is still unresolved 24 h after its attempt, and the replacement it held back has already proceeded. *Check:* the log's `reason` (the provider lookup failed, or a duplicate invoice could not be cancelled) and the provider's invoices whose reference is the charge id. *Action:* fix the cause (a provider outage, the credentials), or cancel the duplicate payable invoice by hand at the provider, then fire the self-heal job (`gcloud scheduler jobs run ikaro-cron-billing-self-heal`); its ambiguous-creation step stores the invoice, cancels it and clears the charge, or marks the charge `FAILED` when the provider holds nothing. A paid invoice is never cancelled: its webhook settles it. *Who:* operator.

#### Provisioned but no subscription

*(repaired automatically within the hour by the self-heal job, M26-S08)* *Symptom:* a tenant older than 15 minutes is denied access and has no `billing.subscriptions` row; the alert fires on two `billing_self_heal_repair_failed` lines for the same tenant within 3 h (self-heal runs hourly, so about 90 minutes after the tenant was created). *Check:* the dead-letter topic of the `create-trial-subscription` subscription (`ikaro-TenantProvisioned-create-trial-subscription`) and the handler's logged cause: no `FeaturePrice` rows for the country, an unknown or `COMPLETED` `registrationId` (UC-110 A8). *Action:* fix the cause, then replay the dead-lettered message (the handler is idempotent). An unknown `registrationId` is not fixed by a replay, because the event keeps it (a `RESERVED` registration is released after one hour, so a late replay finds none): create the trial as an operator step, or let the self-heal job do it (it runs hourly and starts a full 14-day trial at the repair, with no tax id and not exempt), then set `exempt` with UC-137 if the tenant was meant to be free; the manager types the tax id in the billing page. *Who:* operator.

#### Provisioning

*Symptom:* self-heal could not create a tenant's missing trial subscription. *Check:* the tenant exists in `platform.tenants` but has no `billing.subscriptions` row; the `FeaturePrice` rows for its country. *Action:* fix the cause (usually a missing price set or an invalid country), then fire the self-heal job (`gcloud scheduler jobs run ikaro-cron-billing-self-heal`, see § A scheduled job did not run). *Who:* developer.

#### Suspension freeze active

*Symptom:* `billing_suspension_freeze` with `frozen = true`, logged by every hourly self-heal run while the freeze is on (reason `RECONCILE_STALE`: no successful reconcile for 24 h; or `HEALTH_READS_FAILED`: two consecutive failed provider health reads). The status sweep suspends nobody for non-payment meanwhile, so nobody is wrongly suspended. *Check:* `billing.provider_health` (`last_reconcile_ok_at`, `freeze_active`, `freeze_since`, `health_read_failures`), then **Provider incident**. *Action:* restore provider access. **One successful reconcile clears the freeze** (a success newer than `freeze_since` together with a successful health read), on the next self-heal run: fire `ikaro-cron-billing-reconcile`, then `ikaro-cron-billing-self-heal`. *Who:* operator with the provider account.

#### Provider incident

*Symptom:* no successful reconcile for 24 h (the suspension freeze is already active, so nobody is wrongly suspended), account blocked, KYC question or a compromised key. *Check:* `billing.provider_health` (`last_reconcile_ok_at`, `freeze_active`), the provider status page. *Action:* restore provider access or rotate the secret (the secret-rotation entry below), confirm one reconcile succeeds — the freeze clears itself. *Who:* operator with the provider account.

#### Billing email not received

*(M26-S12)* *Symptom:* a manager says a Billing email (charge, receipt, past due, suspended, reactivated, cancelled, plan change, reminder, price change) never arrived; the alert fires on a single `event: "billing_template_missing"` line (a Billing email could not be rendered). *Check:* the backend log for `event: "billing_template_missing"` (a platform template row or its `notifications.json` text is absent: this one also alerts, see `docs/OBSERVABILITY_STRATEGY.md`), then the `<Event>NotificationHandler` log line for the event's correlation id, then `notification.notification_logs` for a `SENT` or `FAILED` row, and the consumer's dead-letter topic `ikaro-<Event>-send-<event>-notification-dlq`. Two cases send nothing by design: a `SubscriptionSuspended` with reason `CANCELED` and a reactivation of an `exempt` subscription. The recipient is the event's `recipientEmail` (the Billing email on the account), else the tenant's managers. *Action:* restore the template (seed migration plus both locale files) or fix the provider failure, then redeliver the dead-lettered message. *Who:* developer.

#### Dispute opened

*Symptom:* `billing_dispute_opened` (`tenantId`, `providerChargeId`): a chargeback request or dispute was opened for a charge. Access is unchanged, but the provider's evidence deadline is short. *Check:* the dispute in the provider console. *Action:* upload the evidence there before its deadline; a lost dispute is handled in § Operator cases (**Chargeback evidence**). *Who:* operator.

#### Billing job did not run

*Symptom:* the issue, status-sweep, reminders, reconcile or tenant purge job wrote no `billing_<job>_run` line in its window (2 h for the hourly jobs, 25 h for the daily ones; the purge sweep's line is `billing_tenant_purge_run`). A job that is still paused is excluded: its alert is disabled while the job is in `paused_job_keys` (all seven billing jobs in production). *Check:* `gcloud scheduler jobs describe ikaro-cron-billing-<name> --location=<region>` (state and last attempt), the dead-letter topic of the job's subscription, then the backend log for the job's error; § A scheduled job did not run. *Action:* fix the cause, then `gcloud scheduler jobs run ikaro-cron-billing-<name> --location=<region>`; the alert recovers with the next run line. *Who:* on-call developer.

#### Dev clock (non-production)

*Symptom:* two requests see different times after an advance. *Cause:* the advanceable clock's offset lives in the process, so it is only valid on one instance. *Action:* hold the staging backend Cloud Run service to a single instance while the clock is in use; `GET /internal/dev/clock` returns `{ offsetMs, instanceId }` to show which instance answered (UC-138). The routes need both `X-Internal-Key` and `X-Platform-Admin-Key`; `scripts/billing-clock-advance.sh` sends both from `INTERNAL_API_KEY` and `PLATFORM_ADMIN_KEY`. On staging the backend is on internal ingress, so run the script from the relay VM's SSH shell (§ Staging) with `BACKEND_URL` and both keys exported; the script reaches the VM only with the same Foundation `additional_scripts` wiring as `billing-operator.sh` (carried to M26-S43, § Staging step 5), so until then paste the `curl` of the route it wraps (`POST $BACKEND_URL/internal/dev/clock/advance`, the same two headers). *Who:* developer.

#### Simulate a provider event, or reach a billing state (non-production, M26-S13)

*Symptom:* you need a charge paid, refunded, charged back or duplicated without a provider account, or a tenant in `ACTIVE`, `PAST_DUE` or `SUSPENDED`. *Action:* locally, `scripts/billing-simulate.sh --tenant-id <id> --event PAID_PIX [--delivery NORMAL|DUPLICATE|DELAYED|OUT_OF_ORDER] [--failure PROVIDER_5XX|LINK_EXPIRED|INVALID_LOCATION]` (or `apps/backend/http/billing/dev-billing.http`) with `INTERNAL_API_KEY` and `PLATFORM_ADMIN_KEY` exported; on staging the backend is on internal ingress, so open the relay VM (§ Staging) and paste the same `curl` (`POST $BACKEND_URL/internal/dev/billing/provider/simulate`, headers `X-Internal-Key` and `X-Platform-Admin-Key`), because the script is not installed there (no Foundation wiring: staging use is a handful of checks). It works only for a `*_FAKE` subscription: a staging subscription created before M26-S37 has `BRL_FAKE`, one created since has `BRL_ASAAS_SANDBOX` and takes its payments from the real sandbox. **There is no seed endpoint:** a state is a recipe over the primitives. The `simulate` steps below run on the local stack (every tenant there is `BRL_FAKE`) and, on staging, only on a retained `BRL_FAKE` subscription: a tenant provisioned there now is `BRL_ASAAS_SANDBOX`, `simulate` answers `409 NOT_FAKE_PROFILE` for it, and its payment comes from the real sandbox (`POST /v3/sandbox/payment/{id}/confirm`). The recipe, in this order — provision a tenant (`scripts/provision-tenant.sh`), `scripts/billing-clock-advance.sh` to ten days before trial end, `POST /cron/billing-issue-charges` and wait for the charge, `simulate` `PAID_PIX`, advance past trial end and `POST /cron/billing-status-sweep` for `ACTIVE`; leave the next charge unpaid, advance past its due date and run the sweep for `PAST_DUE`, advance 14 more days and run it again for `SUSPENDED` (`NON_PAYMENT`). The cron routes only publish a trigger, so wait for the effect by reading the tenant's state (`billing-operator.sh list`), never by sleeping. The recipes are coded once, as small steps, in the E2E helper `apps/web/e2e/helpers/billing/billing-seed.ts` (M26-S35) for the Playwright specs; by hand, follow the steps above. *Cautions:* on staging the webhook parser is the deployment's own (Asaas), so `simulate` of a lost chargeback (`CHARGEBACK_LOST`, the fake's own event) on a retained `BRL_FAKE` subscription is read as an unknown event and ignored; every other simulated event is Asaas-shaped and processes; the clock is process-global and forward-only, so every tenant on that backend ages with it (use a stack nobody else is using; one instance on staging); `simulate` answers `409` when the event does not apply to the charge, or when the fake does not know the charge (it keeps its charges in memory, so a restarted or second instance has forgotten it: create a new charge). The staging check carried from M26-S03 (carried on to M26-S43's relay-VM pass: M26-S36 could not run it) is one `simulate` (e.g. `PAID_PIX`) on a `BRL_FAKE` staging subscription and the `audit-log` consumer logging the resulting `ChargePaid`. *Who:* developer.

#### Purge

*What it is (UC-132, UC-141, UC-147).* A purge erases a tenant in nine steps, one per participant, each recorded on the job row: BOOKING, CUSTOMER, STAFF, LOYALTY, NOTIFICATION, BILLING, STORAGE and PROVIDER run after `TenantPurgeRequested`, then PLATFORM last (its own data, the `tenants` row and the slug). Three things start one: the daily sweep (a suspended tenant 90 days after its suspension if it never paid, 180 if it paid at least once, warned seven days before; a manager's discarded trial 24 hours after its `SELF_DISCARD` suspension, with no warning), which is the only thing that erases a discarded trial, and the operator delete (`scripts/billing-operator.sh delete`, UC-147). The alerts have one entry each below: **Purge job failed or stalled**, **Purge provider incomplete**, **Payment during a purge** and **Purge warning email failed**; a dead-lettered purge message pages through the shared DLQ alert and uses the first of them.

*The daily sweep runs on its own (M27-S23).* The scheduler job `ikaro-cron-billing-tenant-purge` (`0 4 * * *` UTC, 01:00 in São Paulo) runs in staging and is paused in production, where it is in `local.paused_billing_scheduler_jobs` with the six M26 jobs (production's backend is still the bootstrap image; M26-S39 enables it), so its "did not run" alert (`billing_tenant_purge_run`, 25 h; **Billing job did not run**) is enabled in staging and disabled in production. There is no rollout flag: the daily run, `POST /cron/billing-tenant-purge` (the relay VM, `apps/backend/http/billing/cron.http`) and a Pub/Sub publish to `ikaro-cron-billing-tenant-purge` all act at once, so a tenant you did not mean to touch must be exempt or reactivated before it reaches its warning. Check what is eligible first. Read-only, in Cloud SQL Studio as `ikaro_migrator`: `SELECT tenant_id, suspension_reason, has_ever_paid, suspended_at, purge_warning_7_sent_at FROM billing.subscriptions WHERE status = 'SUSPENDED' AND NOT exempt AND purge_requested_at IS NULL ORDER BY suspended_at;` A row is selected for its seven-day warning once it is suspended 83 days (never paid) or 173 days (paid at least once), and for purge after the warning, or, for `SELF_DISCARD`, after 24 hours; never `elviodentista` or `smassagem` (exempt, so never selected). The first manual run on an empty selection logs one `billing_tenant_purge_run` with `selected: 0`. The four purge alerts below and the DLQ alert are always enabled, because the manual delete, the discard and a retry write the same lines as the sweep. To halt new purges add the job key to that environment's paused list (`local.paused_billing_scheduler_jobs`, production's list; staging has none and needs one added) through the deployment pipeline (a `gcloud scheduler jobs pause` is undone by the next apply); a purge already accepted keeps running.

*Staging verification record (M27-S25, 2026-12-29).* The dashboard "Excluir" erased two disposable self-signup tenants, suspended for more than 24 hours, both with reason `OPERATOR_REQUEST`. Tenant `01a2ba02-d9e4-72b6-a56d-3e474214eb6e` (job `01a2c2c4-234a-7880-834d-1129887f85ab`, completed 17:06:19 UTC, nine steps shown complete on the dashboard) had 1,050 objects under its private `tenants/` prefix, above the 1,000 batch size; `tenant_purge_completed` counted `gcs_private_tenants: 1050`, `gcs_public_tenants: 1`, `gcs_private_tmp: 1`, and its three prefixes listed empty afterwards, while the other tenant's objects survived. Its slug was accepted by a new self-signup. The second tenant (`01a2ba06-ba7f-7792-a315-c8fba348a2c7`, job `01a2c2c9-e453-7ad3-bfde-471468d88595`, completed 17:12:25 UTC) was erased the same way. No purge alert and no DLQ alert opened on 2026-12-29. The backend p99 latency alert opened at 17:10:36 UTC: six `/pubsub/push` requests at 17:06:07, as the first purge started, took 2.3 to 6.2 s and returned `204` (cause not investigated). The collector export-failure alert fired about 17:17 UTC: spans dropped with `context deadline exceeded` between 17:11:50 and 17:12:29 (cause not investigated). The CLI `delete` and relay-VM path is **not** proven (assigned to M26-S39), and no failure or retry was forced in staging.

*Automatic selection, staging (M27-S25b, 2026-12-29).* With runs started by hand on dates edited in SQL, the sweep erased a discarded trial (`SELF_SERVICE_DISCARD`), sent the seven-day warning, held a tenant past 90 days while that warning was fresh, and erased it once the warning was eight days old (`SUSPENSION_AGE`). **Not proven:** the daily schedule selecting a tenant by itself and seven real days elapsing (both M26-S39), and the paid-tenant path. Ids and times: `plan/M27-TENANT-PURGE.md`.

*Deleting an active or exempt tenant (UC-147).* The delete is refused until the tenant is suspended for 24 hours and is not exempt, so: `exempt <tenantId> --clear` first if it is exempt (`suspend` refuses an exempt tenant, and clearing starts a fresh trial), then `suspend`, wait 24 hours, then `delete <tenantId> --confirm-slug <slug> --reason … --operator …` (Ikaro's own tenant is never deletable). Never take the permanent staging tenants `elviodentista` and `smassagem` (below), from the accounts grid or the CLI.

*After a database restore.* A restore can bring back tenants that had already been purged, with their data. This is rare and harmless to the tenant's customers, so there is no special path: find the affected tenants in the `tenant_purge_completed` log (Cloud Logging is outside the database and outlives the 7 retained backups; filter by the time range between the snapshot and the restore, key `tenant_id`), then for each one suspend it, wait the 24 hours of `PURGE_MIN_SUSPENSION_HOURS` and run the ordinary delete (`scripts/billing-operator.sh delete`, UC-147). Do not delete a tenant that is not in the log. Keep restored traffic isolated until the deletes finish.

*Data-subject erasure (LGPD).* An individual's request is not a purge (see **Individual export or erasure** under Operator cases). The response time the owner commits to is an open decision of M17-S51: the placeholder here is `<days: owner to supply>`, and no figure may be quoted to a requester until it is supplied.

#### Purge job failed or stalled

*Symptom:* the `billing_purge_job_failed` alert fires (a participant hit a permanent error and the job is `FAILED`), or the shared DLQ alert ("DLQ has undelivered messages") fires for a `ikaro-TenantPurge…-dlq-inspect` subscription (a transient error outlasted Pub/Sub's retries: the job stays `IN_PROGRESS`). *Check:* no monitor repairs anything by itself, every retry is a click. A permanent error marks the job `FAILED` at once; the grid shows the participant and a short code (`FK_VIOLATION`, `CHECK_VIOLATION`, `UNIQUE_VIOLATION`, `NOT_NULL_VIOLATION`, `DATA_ERROR`, `SCHEMA_ERROR`, `INVARIANT`) and the constraint name when there is one. Read the participant's own error log line and trace by tenant and job id for the detail (the job row never holds it). A transient error (lock wait, deadlock, connection loss, a provider or storage outage) is retried by Pub/Sub by itself, and so is a delivery that finds the step leased by another one (an instance killed mid-step resumes once the 2-minute lease expires); inspect the native per-consumer `-dlq-inspect` subscription (§ A message landed in a dead-letter topic) for diagnostics. *Action:* fix the cause, which is normally a code fix for a missed foreign-key order or a data problem for that tenant, then use "Tentar novamente" or `scripts/billing-operator.sh retry <tenantId> --operator <name> --reason <text>`: completed steps and checkpoints are kept and the work resumes. **Do not replay a purge-job dead letter (`TenantPurgeRequested`, `TenantPurgeContextCompleted`, `TenantPurgeRootRequested`) by re-publishing it:** the retry is the one way back, and it resumes at the last committed batch. A `TenantPurgeWarning` dead letter is different: the warning e-mail goes out before any purge job exists, so the retry answers `absent`; see **Purge warning email failed**. Once the job moves again, drain the dead letter (`gcloud pubsub subscriptions pull <dlq-inspect-subscription> --project=<project> --auto-ack --limit=<n>`) or the DLQ alert stays open for the seven days the message is kept. Verify explicit COMPLETED on the dashboard via the exact tenant filter (the shell `list` does not show purge jobs); a missing row proves nothing. The retry audit payload is empty. A job that stops moving with no alert yet (for example work stranded by an instance killed mid-batch whose redeliveries have not run out) shows "Sem progresso" in the grid after an hour with no committed progress, and the same retry resumes it. *A dead letter on `ikaro-cron-billing-tenant-purge-billing-tenant-purge-dlq-inspect` is different:* it is the daily selection itself that failed (a selection or one tenant's request threw, so the trigger was nacked five times), not a purge job, so there is no job to retry. Read the `billing_tenant_purge_run` and `billing_tenant_purge_failed` lines, fix the cause, then re-publish the trigger (`POST /cron/billing-tenant-purge`; the sweep is idempotent) or wait for the next run, and drain the dead letter. *Who:* on-call developer for the cause, operator for the retry.

#### Purge provider incomplete

*Symptom:* the `billing_purge_provider_incomplete` alert fires: the PROVIDER step completed with charges still open at the provider (the erasure goes on; it never blocks forever, decision 18). *Check:* for `PAYMENT_UNVERIFIED`, reconcile the provider transaction against local fiscal records before cancellation or return. The warning lists the first 50 ids; `totalPaymentUnverified` is the exact count (a lower bound when `totalPaymentUnverifiedIsLowerBound` is set), and every unverified charge also stays in the unresolved set the tenant-scoped query returns. The PROVIDER step's completion carries the first 100 unresolved charge ids (`chargeIds`) and the exact total (`totalUnresolved`); when the total is larger, list the rest with the unresolved query: the tenant's charges that are `PENDING` or `OVERDUE`, or `CANCELED` with `provider_cancel_pending = true`, or `CANCELED` with `provider_creation_status = 'PENDING'`, no `provider_charge_id` and a recorded creation attempt. `paymentUnverifiedIds` (first 50, with `totalPaymentUnverified`) lists the charges the provider says are paid; the same ids are logged one per line as `billing_purge_payment_unverified`. *Action:* check ambiguous creations, missing adapters and open invoices in the provider dashboard, cancel the payable invoices by hand in the provider dashboard, reconcile any payments and record evidence in the incident before closing. Reconciliation jobs exclude purging tenants. *Who:* operator.

#### Payment during a purge

*Symptom:* the `billing_payment_during_purge` alert fires: a payment landed after the tenant's purge job exists. *Check:* the log line names the tenant and the charge. The payment is recorded and the purge continues. *Action:* Ikaro does not refund as a product feature, so returning the money is a by-hand exceptional act from the provider dashboard, and the charge row is kept (fiscal). Record the return in the incident. *Who:* operator.

#### Purge warning email failed

*Symptom:* the `notification_purge_warning_failed` alert (a warning, not a page) fires: the seven-day warning e-mail failed to send. *Check:* Pub/Sub retries the send and the failure does not hold the purge, so look at the notification log for the tenant. *Action:* normally nothing, the retry delivers it. If the message reaches its dead-letter queue (`ikaro-TenantPurgeWarning-*-dlq-inspect`), fix the cause and replay it with § A message landed in a dead-letter topic while the tenant is still eligible. Do not use `exempt` as a hold until the e-mail is sent: it is a state change that reactivates the tenant and ends its purge eligibility, and a warning handled after that is acknowledged without sending and is not resent. Exempting a tenant is a decision for the owner, not a notification step. *Who:* operator.

#### Catalog

*Symptom:* a price row is missing for an enabled country. *Check:* normally caught at **deploy time** by the startup / CI check, not at runtime. *Action:* add the price with `PUT /internal/billing/feature-prices` (UC-112, M26-S38) before enabling the country. This runbook has no alert policy: the case is prevented by the startup / CI check. *Who:* operator.

#### Provider keys: the key-mode precondition and the Stripe webhook endpoint

*Why it exists (M28-S03):* the backend refuses to start when a provider API key is of the other mode than `APP_ENV` (`assertProviderApiKeyAllowed`, `docs/ENGINEERING_RULES_INFRA.md` § Billing configuration): production accepts only a live key, staging and local only a test key, and a key that is not a key at all (empty, blank, a `pk_` or `sk_org_` or `whsec_` value, a body with whitespace) is refused everywhere. An environment variable that is **unset** is not an error: the adapter is simply not served. A secret that is **mounted** (`secret_env_vars`, every environment except production while `bootstrap_mode` is true) is not an unset variable: Cloud Run resolves its `latest` version when the revision is created, so a mounted secret with **no version** fails the whole revision before the app starts (`infra/terraform/modules/cloudrun-service/main.tf`). Populate a mounted secret before the deploy that mounts it. A refused key (wrong mode or wrong shape) also stops the new revision from starting, and the previous one keeps serving.

**Precondition before any deploy that holds a key (pass or fail only, never print the value).** The Asaas prefixes (`$aact_hmlg_` sandbox, `$aact_prod_` live) come from the Asaas documentation, not from our own keys, so confirm each environment's stored value once. The check matches the **whole** value, the way the backend does (a prefix, then a body with no whitespace, and nothing trimmed), so a value with a trailing newline fails here as it would fail at startup:

```bash
PROJECT=ikaro-staging   # ikaro-prod for production
check_key() { gcloud secrets versions access latest --secret "$1" --project "$PROJECT" \
  | python3 -c 'import re,sys; sys.exit(0 if re.fullmatch(sys.argv[1], sys.stdin.read()) else 1)' "$2" \
  && echo PASS || echo FAIL; }
check_key asaas-api-key '\$aact_hmlg_\S+'      # production: '\$aact_prod_\S+'
check_key stripe-secret-key '(sk|rk)_test_\S+'  # production: '(sk|rk)_live_\S+'
```

A `FAIL` means the deploy would stop the backend from starting: fix the stored value first (a new Secret Manager version), then deploy. A `FAIL` on a secret with no version is expected until it is populated, and a mounted secret must be populated before the deploy that mounts it.

**Register the Stripe webhook endpoint (staging first; production at M17-S37).** Set `PROJECT`, `GATEWAY` and the key for the **target** environment: the endpoint URL and the project that stores the signing secret must be the same environment's. Run it in your own terminal. The API key is typed at a hidden prompt, goes to `curl` on stdin (never as an argument: `ps` lists arguments), and the signing secret that Stripe returns **once** goes straight into Secret Manager and is never printed:

```bash
PROJECT=ikaro-staging   # ikaro-prod for production, with the live key
GATEWAY="<the web gateway origin of that environment; staging: § Reach the staging web gateway>"
read -rs STRIPE_KEY; echo
URL="$GATEWAY/v1/public/billing/webhooks/stripe"
SECRET_AND_ID=$(printf 'header = "Authorization: Bearer %s"\n' "$STRIPE_KEY" | curl -sS --config - \
  https://api.stripe.com/v1/webhook_endpoints \
  --data-urlencode "url=$URL" --data-urlencode "api_version=2026-12-16.endive" \
  -d "enabled_events[]=invoice.paid" -d "enabled_events[]=invoice.voided" \
  -d "enabled_events[]=charge.refunded" -d "enabled_events[]=charge.dispute.created" \
  -d "enabled_events[]=charge.dispute.updated" -d "enabled_events[]=charge.dispute.closed" \
  | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["id"], d["secret"])')
ENDPOINT_ID=${SECRET_AND_ID%% *}
[ -n "$SECRET_AND_ID" ] && printf '%s' "${SECRET_AND_ID#* }" | gcloud secrets versions add stripe-webhook-secret --project "$PROJECT" --data-file=-
unset STRIPE_KEY SECRET_AND_ID
echo "endpoint id: $ENDPOINT_ID"
```

The `api_version` is the `STRIPE_API_VERSION` constant (`stripe-api-version.ts`), so an endpoint never follows the account default, and the six events are exactly the ones the processor acts on (`refund.*` are not subscribed: the refund state is re-read from the charge). **Read it back** (`GET /v1/webhook_endpoints/<id>` with the same stdin header) and check `status` is `enabled`, `api_version` is the constant and `enabled_events` is the six. Until M28-S06 ships the route, Stripe's deliveries answer `404`, and what Stripe does to an endpoint that keeps failing (it may disable it) is not observed (gate G6): re-read its `status` before relying on it.

**Orphan recovery.** The secret cannot be read from Stripe again. If the value did not reach Secret Manager (the command failed after the endpoint was created, the terminal closed), the endpoint is an orphan: `DELETE /v1/webhook_endpoints/<id>` (same stdin header), then register it again and store the new secret. Never keep the first endpoint "for later".

**Rotating the Stripe API key.** Create the new key in the Stripe dashboard (a restricted `rk_` key with only the permissions the adapter needs is preferred), add it as a new version of `stripe-secret-key`, run the precondition, redeploy the backend, confirm one call succeeds, then roll or delete the old key in Stripe. The staging value is the S01 probe key, an unrestricted test-mode key that the owner chose on 2026-12-29 to keep for now (no date set); production never holds a test key, and a restricted key is the target for any later rotation. **Rotating the webhook signing secret** is a new endpoint (above): register it and store its secret as a new version of `stripe-webhook-secret`, then **force a new BFF revision** (a running revision keeps the old value: `infra/terraform/SECRETS.md` § Rotation procedure, step 3: re-run the deploy pipeline, or force a real spec change), confirm the revision is healthy and that one delivery signed by the new endpoint verifies, and only then delete the old endpoint. Until the redeploy, a delivery from the new endpoint fails verification and Stripe retries it.

*Who:* operator.

### Operator cases

**From the dashboard (M26-S42).** The owner's manager does the account and price cases below from "Somente Ikaro" in the dashboard (`/dashboard/platform/accounts`, `/dashboard/platform/prices`): no relay VM, and the audit row records the signed-in manager's staff id. The script route that follows stays for what the dashboard does not cover (scripted runs, the full investigation list) and for when no manager login is available.

**How to run the operator routes from a shell.** The backend is on internal ingress, so they are reachable only from the relay VM's shell: bring it up with `scripts/relay-vm-up.sh` (merge the PR and apply Foundation, § Staging → Provision a tenant steps 1–4), copy the scripts to the VM as in step 5 of that section (`billing-operator.sh` is **not yet installed on the VM**), SSH in, run `bash ~/billing-operator.sh <suspend|unsuspend|grace|exempt|delete|retry|list> …` (the same applies wherever this runbook says `billing-operator.sh` or `scripts/billing-operator.sh`; the VM has its own copy only once the Foundation `additional_scripts` wiring is applied, carried to M26-S43, § Staging step 5; the script gets the project, backend URL, identity token and both keys from the VM; `--help` lists every flag), then `scripts/relay-vm-down.sh` (§ Staging). Every write needs `--reason "<why>"` and `--operator "<your name>"`: the name is stored as the audit row's actor, and because the platform key is shared it is the name you claim, not a verified identity. `billing-operator.sh list [--status …]` is the read-only lookup of subscription status per tenant, not a worklist.

- **Abuse or takedown of a hotsite:** `scripts/billing-operator.sh suspend <tenantId> --reason … --operator …` (reason `OPERATOR`: no recovery charge is issued, payment does not lift it; refused with `403` for an exempt tenant); lift later with `unsuspend`. Audited. *Who:* operator.
- **Offboard a tenant from the shell (M27-S18, built):** `scripts/billing-operator.sh suspend <tenantId> --reason … --operator …` (UC-111: starts the 90/180-day clock) and, 24 hours later, `delete <tenantId> --confirm-slug <slug> --reason … --operator …` (UC-147: `OPERATOR_REQUEST` purge of a tenant suspended for at least 24 hours, never Ikaro's own; an exempt or active tenant first has its exemption removed and is suspended; never run it against the permanent staging billing tenants below). The dashboard "Suspender" row action (`journeys/platform/accounts.md`) is the same use case as `suspend`; "Excluir", the job state on the row and the progress page with "Tentar novamente" (M27-S19) are the same use cases as the `delete` and `retry` verbs. *Who:* operator.
- **Staging billing test tenant (M25-S32):** staging keeps two permanent synthetic tenants for billing checks, never removed. `elviodentista` (created with `provision-tenant.sh --exempt`, one simple bookable service) is the one you suspend; `smassagem` is the "other tenant" whose customers must receive nothing. Because `suspend` refuses an exempt tenant, run on the relay VM: `billing-operator.sh exempt <tenantId> --clear`, `suspend`, `unsuspend`, `exempt <tenantId> --set` (each with `--reason` and `--operator`), and leave the tenant active and exempt, or the non-payment path will suspend it later. The S28 email check needs upcoming `APPROVED` bookings: one logged-in customer (Dev Login is an API, `POST /auth/dev-login`, not a screen) with two bookings, plus a guest booking and a `PENDING` booking, each guest on its own plus-alias of the operator's inbox, and one upcoming approved booking for a `smassagem` client; bookings in the past do not count, so re-seed them before each run. The run proves one email for the customer's two bookings and nothing for the guest, the pending booking or `smassagem`; the two-different-customers case is covered by unit and integration specs only. Evidence: each write leaves a `billing.operator_audit` row (read in Cloud SQL Studio as `ikaro_migrator`; the reason is in `payload.reason`), the audit-log consumer logs `<Event> received`, Brevo's transactional log and the inbox show the one email, and the six `-dlq-inspect` subscriptions stay empty. The hotsite revalidation consumers log `Hotsite revalidated` (with `tenantId` and `correlationId`) on success, so the evidence there is that line in Cloud Logging plus the public page flipping to Unavailable and back. Tear the relay VM down afterwards (`scripts/relay-vm-down.sh staging`, then apply Foundation). *Who:* operator.
- **Chargeback evidence:** an opened dispute changes no access; the webhook logs a structured `billing_dispute_opened` line that raises an alert (**Dispute opened** above) — upload the evidence in the provider console before its deadline. A lost dispute is recorded `CHARGEBACK` and suspends the tenant automatically (`PAYMENT_REVERSED`) **only once the Asaas event that finalises a lost dispute has been verified**; until then (the launch state) chargeback-driven suspension is off, so a lost dispute is handled manually: suspend the tenant with `scripts/billing-operator.sh suspend` (reason `OPERATOR`), and lift it with `unsuspend` if the dispute is later won. *Who:* operator.
- **Refund outside the no-refund policy:** **a full refund of the current period triggers `PAYMENT_REVERSED`** — the tenant is suspended and a recovery charge is issued. Safe order: prefer a partial refund (changes no access); for a full goodwill refund of a tenant that should keep service, first set the tenant `exempt` and clear it afterwards (`unsuspend` lifts only an `OPERATOR` suspension: after `PAYMENT_REVERSED`, operator unsuspend is refused with `409 BILLING_UNSUSPEND_NOT_ALLOWED` and marking the tenant `exempt` is the only operator way back). A full refund of the **first** invoice while the tenant is still `TRIALING` suspends nobody (the charge stays `REFUNDED`, is treated as unpaid at trial end and the recovery path (a recovery charge) applies; the first charge is not re-issued, since `UQ_billing_charges_period` ignores only `CANCELED`). Also cancel the NFS-e in the provider account (BR only). The refund webhook records the result. For a US (Stripe, from M28) tenant the refund is made by hand in the Stripe dashboard, because Ikaro has no refund tool; Stripe's refund event normalizes to the same `PaymentRefunded` path (the event names are confirmed by the M28 probe). *Who:* operator.
- **Individual export or erasure:** verify the requester, authority and tenant–customer relationship. Follow M17-S51’s individual export or deletion procedure for that relationship only. If scope, authority or the procedure is unresolved, stop and escalate to the privacy owner. Never use UC-147, discard, re-purge or tenant offboarding to fulfil an individual request. Whole-business closure requires separate explicit authorization. The response-time commitment is an open owner decision (M17-S51, placeholder in **Purge**): quote no figure until it is supplied.
- **Interim — a never-paid tenant with a wrong slug or country, or a lapsed unpaid trial, blocks re-signup:** the manager's self-service discard (`docs/USE_CASES.md` UC-141, "Descartar este teste", M27-S20) is built, and so is the daily sweep that requests the purge of a discarded tenant 24 hours after its `SELF_DISCARD` suspension (M27-S22, trigger and scheduler job M27-S23), and that job runs daily, so a discard suspends the tenant and the sweep erases it 24 to 48 hours later; until then the slug and tax id stay taken, and the trial-not-available page gives sign-in guidance for the same verified Google account and tells a tax-id-only match to contact Ikaro. If the manager cannot discard, the operator suspends the tenant (unless it is already suspended), waits 24 hours and runs `scripts/billing-operator.sh delete <tenantId> --confirm-slug <slug> --reason … --operator …` (UC-147, reason `OPERATOR_REQUEST`). *Who:* operator.
- **Provider-side incident beyond the freeze:** see **Provider incident** above. *Who:* operator.
- **Secret rotation (provider keys, webhook tokens):** create the new secret version in Secret Manager, redeploy, update the token at the provider, then confirm a webhook and one reconcile succeed. Sandbox and live secrets are separate entries, and a new key must pass the key-mode precondition first (**Provider keys** above): a key of the other mode than `APP_ENV` stops the new revision from starting. **Name every copy so none is forgotten:** the Secret Manager entries `asaas-api-key`, `asaas-webhook-token`, `stripe-secret-key` and `stripe-webhook-secret` in each environment project (the Stripe signing secret is rotated by registering a new endpoint, **Provider keys** above), and the GitHub repository secret `ASAAS_API_KEY_SANDBOX` (the weekly sandbox contract job, `weekly-billing-contract.yml`; the same sandbox account is shared with staging, so rotate that copy too). The weekly job needs no webhook token: it never receives a webhook. *Who:* operator, yearly or on incident.

