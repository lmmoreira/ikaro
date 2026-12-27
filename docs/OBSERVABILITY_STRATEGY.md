# Observability Strategy

> **When to load:** adding or changing a span, a log line, a metric, an alert, a dashboard or the OTel/collector setup; debugging missing traces, missing logs or a silent alert; deciding where an observability change belongs. Covers the backend and BFF (instrumented), the collector sidecar, Cloud Logging and the Terraform `monitoring` module. The web app is not instrumented. Incident history and durable hardening rules live in `docs/ENGINEERING_RULES_INFRA.md`; the collector's rebuild path and trace-loss playbook live in `infra/docker/otel-collector/README.md`.
> **Tags:** infra, backend, bff

Ikaro instruments the backend and BFF with OpenTelemetry (OTel), ships traces and metrics through an OTel Collector sidecar to Google Cloud's managed backends, and writes structured JSON logs to stdout for Cloud Logging. There is no self-hosted Prometheus, Grafana, Loki or Tempo stack and no `pnpm obs` command; that design (old M14) was never shipped and is superseded by M17.

**The vendor boundary.** GCP appears in exactly two places: the exporter blocks in `infra/docker/otel-collector/config.yaml`, and the log field names in `packages/observability/src/gcp-log-vendor-formatter.ts`. Application code speaks OTLP and structured stdout only. Changing vendor means editing those two places, not the apps (M17 D9).

## 1. Signal path

```
backend / BFF process
  ├─ traces  ─ OTel SDK ─ OTLP/HTTP ─┐
  ├─ metrics ─ OTel SDK ─ OTLP/HTTP ─┼─> collector sidecar (localhost:4318)
  │                                   │     memory_limiter → resource_detection → batch
  │                                   ├─> traces  → Cloud Trace            (googlecloud exporter)
  │                                   └─> metrics → Managed Prometheus      (googlemanagedprometheus exporter)
  └─ logs ─ JSON on stdout ─> Cloud Run ─> Cloud Logging   (does NOT pass through the collector)
```

- **Logs bypass the collector.** The collector has no logs pipeline. Cloud Run forwards each container's stdout and stderr to Cloud Logging. The collector's own stderr (for example `Exporting failed. Dropping data.`) lands in Cloud Logging the same way, and one alert is built on it (§7).
- **Web** (`apps/web`) has no OTel SDK. A trace starts at the BFF. The web service's signals are Cloud Run built-in metrics, its uptime check and its stdout.
- **Trace↔log link.** Each log line carries the active `traceId`/`spanId`, and with `LOG_VENDOR=gcp` (default) and `GCP_PROJECT` set, also the `logging.googleapis.com/trace` and `logging.googleapis.com/spanId` fields that make Cloud Logging link a line to its trace.
- **Per-service difference.** Backend passes `{ postgres: true }` to `bootstrapTracing()` (adds `pg` client spans). The BFF has no database.

## 2. Configuration

| Variable | Default | Effect |
|---|---|---|
| `APP_ENV` | `local` | `local` turns the OTel SDK off (so tests and local dev make no export attempts); `staging`/`production` turn it on. Also sets the `deployment.environment.name` resource attribute. |
| `OTEL_SDK_DISABLED` | unset | When set, always wins over the `APP_ENV` default, in either direction. Only the exact string `true` disables the SDK; any other set value (`false`, `1`, empty) enables it (`packages/observability/src/otel-sdk-disabled.ts`). |
| `OTEL_TRACES_SAMPLER_ARG` | `1.0` | Sampling ratio. Prod sets `0.1`; staging leaves the default (100%). Never branch on `NODE_ENV` for this: both cloud environments build with `NODE_ENV=production`. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` (and `_TRACES_` / `_METRICS_` variants) | `http://localhost:4318/v1/traces` and `/v1/metrics` | Where the SDK sends OTLP. The default is the sidecar, which shares the instance's network namespace. Terraform sets none of these. |
| `SERVICE_NAME` | `ikaro-backend` / `ikaro-bff` | `service.name` resource attribute. |
| `LOG_LEVEL` | `INFO` | `VERBOSE`, `DEBUG`, `INFO`, `WARN`, `ERROR`. Staging runs `DEBUG`. |
| `LOG_VENDOR` | `gcp` | `gcp` adds the Cloud Logging trace fields; `none` omits them. |
| `GCP_PROJECT` | unset | Required for the trace↔log link fields above. |

`tracing.ts` in each app must load before anything else (the `start`/`dev` scripts preload it), so auto-instrumentation can patch `http`, `express` and `pg` before they are imported.

## 3. Traces

**Sampler.** A `ParentBasedSampler` whose root, `remoteParentNotSampled` and `localParentNotSampled` branches all use `TraceIdRatioBasedSampler(ratio)` (`createSampler()`). The two non-root overrides are mandatory: OTel's defaults trust an inherited "not sampled" decision and silently dropped roughly 75–89% of real traces before export. A test pins this.

**Span processing.** `SimpleSpanProcessor` exports each span as it ends, not `BatchSpanProcessor`. Batching in the app was measured losing spans on CPU-throttled Cloud Run instances because its flush is timer-driven. The exporter's `concurrencyLimit` is 200 (the default of 30 rejected 598 exports in 80 minutes). The collector then batches (§6).

**Auto-instrumentation.** `http`, `express`, `nestjs-core`, and `pg` for the backend. The `fs` instrumentation is off (too noisy). Health checks (`/health/*` and `/v1/health/*`) are not traced; `isHealthCheckPath()` checks the parsed pathname only, because two earlier versions mis-matched.

**Span attributes.** Set through `ITracingPort` (never import `@opentelemetry/api` in app code):

| Attribute | Set by | Note |
|---|---|---|
| `correlation.id` | `CorrelationMiddleware` (backend and BFF) | Runs before guards, so it is present even on guard-rejected requests. |
| `tenant.id`, `user.id` | `RequestInterceptor` | Absent on a guard-rejected request (interceptors never run for it), and on BFF routes with no resolved tenant. `user.id` only when an actor is known. |
| `error.code` | the shared error filter (`base-error.filter.ts`) | The API error code; `AUTH_INTERNAL_ERROR` for unhandled errors. |
| `chatbot.session_id`, `chatbot.provider`, `chatbot.model_id`, `chatbot.input_tokens`, `chatbot.output_tokens`, `chatbot.cap_rejected`, `chatbot.tier`, `chatbot.override` | `send-chat-message.use-case.ts`, `chatbot-cap-check.helpers.ts`, `chatbot-config-resolver.service.ts` | Chat request cost and which cap layer rejected it (`cap_rejected` also takes `provider_unavailable` and `not_entitled`); `tier` is the resolved `BASIC`/`PLUS`, and `override` is true when the tenant's own settings changed the model, provider or a cap, so a tenant on another model is never silent. |

**Pub/Sub.** The outbox publisher injects the active trace context into the message `attributes`. The consumer side restores it with `runWithExtractedContext()` and opens a span per dispatch branch: `pubsub.event.<EventName>` and `pubsub.trigger.<TriggerName>`. Every dispatcher branch needs its own span; do not assume two branches behave alike.

**Redaction.** OAuth callback parameters and signed-URL parameters (`code`, `state`, `error`, `error_description`, `sig`, `Signature`, `AWSAccessKeyId`, `X-Goog-Signature`) are replaced with `REDACTED` on both outgoing and incoming request spans (`otel-query-redaction.ts`). The `instrumentation-http` option replaces its defaults rather than extending them, so the list restates them. Add a parameter to `SENSITIVE_QUERY_PARAMS` when a new route receives a secret in its query string.

**Not instrumented on purpose.** No manual business spans inside use cases (deferred in M17-S33 and TD28). The transport-layer dispatch spans above are the only manual ones.

## 4. Metrics

The SDK runs a `PeriodicExportingMetricReader` (default 60 s) with an `OTLPMetricExporter` pinned to **cumulative** temporality, because Managed Prometheus renders other temporalities wrongly. `concurrencyLimit` is 200, carried over from the trace exporter and not yet independently tuned.

The only metrics emitted are the auto-instrumentation ones (HTTP server and client duration from `instrumentation-http`, plus whatever the other enabled instrumentations emit). No application code defines its own OTel instruments. HTTP server duration arrives in Managed Prometheus as `http_server_duration_milliseconds_bucket` with `http_route` and `http_method` labels (the older semantic-convention name; `OTEL_SEMCONV_STABILITY_OPT_IN` is not set). The one dashboard widget that reads it, `POST /v1/bookings — request duration (p99, GMP)`, uses a PromQL `histogram_quantile`; its metric name was derived from the documented translation and the module records that it was not confirmed against live data. Check it in Metrics Explorer (PromQL mode) before relying on it.

**Application and collector are one contract.** Enabling an SDK signal with no matching collector pipeline produces an endless export-failure loop (the SDK's default metrics reader once logged a 404 error on every export, in both services, until the app side was fixed). A collector pipeline with no producer produces a misleading empty dashboard. Change `metricReaders`/`spanProcessors` and `service.pipelines` in the same PR.

**Tenant labels.** Do not add `tenant_id` to OTel metric labels such as per-route HTTP duration: tenant-count-driven cardinality, and the HTTP instrumentation has no safe request-context hook for it. Tenant drill-down belongs in logs and traces. The business log-based counters do carry a `tenant_id` label, which is what the business dashboard's filter uses (§7).

## 5. Logs

`BaseAppLogger` (`packages/observability`) is the only logger; backend and BFF each subclass it as `AppLogger`. It writes one JSON object per line to stdout:

| Field | Meaning |
|---|---|
| `timestamp`, `message`, `service`, `context` | when, what, which service, which class |
| `severity` | Cloud Logging severity: `DEBUG`, `INFO`, `WARNING`, `ERROR` |
| `level` | the app level: `VERBOSE`, `DEBUG`, `INFO`, `WARN`, `ERROR` |
| `traceId`, `spanId` | the active span, or `null` |
| `tenantId`, `correlationId` | added by each app's `enrich()` from the request context; absent in event handlers and jobs unless passed in `LogContext`. The BFF omits `tenantId` when none is resolved. `userId` is never added automatically. |
| `metadata.stack` | the stack trace on `error()` |
| `logging.googleapis.com/trace`, `logging.googleapis.com/spanId` | the trace link (see §1) |

Pass extra fields through the `LogContext` argument. They are spread first, so they can never override the core fields above.

**Log lines other things depend on.** Several metrics and alerts are built from an exact log message or field, so renaming one silently blinds a monitor:

| Depends on | Used by |
|---|---|
| `jsonPayload.message = "[outbox] unpublished backlog"` and field `oldestUnpublishedAgeSeconds` (outbox relay sweep) | `outbox_backlog_age` metric and alert |
| the business-event log calls added in M17-S54 (booking requested, approved, completed; notification failed; customer and staff login) | the six business counters |
| collector stderr text `Exporting failed. Dropping data.` | `collector_export_failure` metric and alert |
| `severity = ERROR` on any Cloud Run revision | `error_count` metric and the ERROR-burst alert |
| `billing_<job>_run` for each of the seven billing jobs (`billing_issue_charges_run`, `billing_status_sweep_run`, `billing_reconcile_run`, `billing_self_heal_run`, `billing_reminders_run`, `billing_provider_events_purge_run`, `billing_tenant_purge_run`), with `correlationId` and the job's counts (reconcile: `scope`, `checked`, `drifted`, `failed`, `selectionFailed`, `truncated`, `outcomes`, `cancelRetries`, `advanced` and `failures`, the count of every failure that fails the run) | the "billing job did not run", "reconcile failing" and "reconcile truncated" alerts (the run line's `drifted` is a per-run total: the drift alert and the corrections tile read the per-charge drift lines in the next row) |
| Built, M27-S21: `late_event_skipped_purge` (`info`, logged by `GatedEventBus` when it drops a purging tenant's event: `tenantId`, `eventId`, `eventName`, `consumerName`, no payload) and `job_skipped_purge` (`info`, once per skipped tenant per run of `ExpirePointsJob` and `NotifyExpiringPointsJob`: `job`, `tenantId`). `billing_purge_job_failed` (built, M27-S15: `error`, logged by `RecordTenantPurgeFailureUseCase` once after the commit that marks the job `FAILED`: `tenantId`, `purgeJobId`, `participant`, `code`, optional `constraint`; no message text, no payload; the full exception is in the participant's own error log, keyed by `tenantId` and `purgeJobId`). Built, M27-S22: `billing_tenant_purge_run` (`info`, once per sweep run, with the job's counts) and `billing_tenant_purge_failed` (`error`, one per failed tenant; the run rethrows the first failure). Built, M27-S11: `billing_purge_provider_incomplete` (`warn`, once per completed PROVIDER step that still has unresolved charges: `event`, `tenantId`, `purgeJobId`, `found`, `cancelled`, `paid`, `unresolved`; no payload, no provider id) and `billing_purge_payment_unverified` (`warn`, once per charge whose provider payment the local state refused to apply: `tenantId`, `purgeJobId`, `chargeId`; the line names the charge so an operator reconciles it by hand). `billing_payment_during_purge` (built, M27-S03b: `warn`, logged by `ApplyChargeFactService` after commit once per non-duplicate `PAID` fact for a purging tenant, including a held-period double payment; no payload), built `notification_purge_warning_failed` (`warn`, M27-S22: `tenantId`, `eventId`, no address, logged when the seven-day warning send throws) Built, M27-S11: `billing_purge_provider_incomplete` (`warn`, once when the PROVIDER step completes with charges still open: `tenantId`, `purgeJobId`, `found`, `cancelled`, `paid`, `unresolved`; the ids are in the step's result metadata, not in the line) and `billing_purge_payment_unverified` (`warn`, once per charge the provider reports paid that the local state refuses to apply: `tenantId`, `purgeJobId`, `chargeId`; reconcile by hand before any cancel or refund). | Alert on missed enabled schedules, lack of progress, failure, unresolved provider work, late payments and a failed purge warning. Correlate `tenant_id` and `purge_job_id` without payloads. `tenant_purge_completed` is diagnostic. See `docs/RUNBOOKS.md` § Purge. |
| `billing_reconcile_drift` and `billing_reconcile_drift_unapplied`, one line per differing charge, with `origin` (`RECONCILE_FULL`, `RECONCILE_AT_RISK`, `REFRESH`) | the "reconcile drift" warning and critical alerts and the corrections tile, which count `origin: "RECONCILE_FULL"` only |
| `billing_charge_creation_failed` with `attempts`; `billing_self_heal_repair_failed` with `tenantId`; `billing_suspension_freeze` with `frozen` and `reason`; `billing_provider_health` with `webhookAlert`; `billing_dispute_opened`; `event: "billing_template_missing"` | the charge-creation-stuck, missing-subscription, freeze-active, webhook-queue-paused, dispute-opened and missing-template alerts |
| `billing_charge_paid` (`source`, `kind`, `paidAt`, `appliedAt`, `lagMs`, `reactivated`) and `billing_kpi_daily` (the rolling values) | the Billing dashboard's KPI widgets |
| the `ikaro-web` Cloud Run request log (`httpRequest.requestUrl` ending `/v1/public/billing/webhooks/asaas`, `httpRequest.status`) | the webhook-failure alert |

**Lock contention.** `runInNewTransaction` writes a `warn` "Transaction aborted by lock contention" with a `sqlState` field (`55P03` lock wait over the 2 s timeout, `40P01` deadlock victim) whenever a transaction loses a lock fight (M23-S49). `tenantId` and `correlationId` are added when it happens inside an HTTP request and are absent in an event handler or job; the SQL text and lock key are never logged. The `error.code` span attribute `AUTH_TRANSACTION_CONTENTION` is set by the shared error filter. A rising count is the signal for a slow lock holder or a lock-order cycle (`docs/LOCK_CATALOG.md` § 6).

**Never log** credentials, OAuth tokens, cookies, full authorization headers, Turnstile tokens, customer message content or other secrets. Redact query strings the same way span attributes are redacted (`otel-query-redaction.ts`).

## 6. Collector sidecar

One image, `infra/docker/otel-collector/`, deployed unmodified to staging and production next to the backend and the BFF (no `project:` field; the exporters detect the project through Application Default Credentials). Pipelines, both with `memory_limiter → resource_detection → batch`:

- traces: `otlp` receiver → `googlecloud` exporter (Cloud Trace)
- metrics: `otlp` receiver → `googlemanagedprometheus` exporter

`batch` is `timeout: 1s`, `send_batch_size: 50`. Each exporter has `timeout: 2s` and `sending_queue.enabled: true`. The `health_check` extension (port 13133) is for manual diagnostics only; the app container deliberately does not wait on it, so a sick collector cannot block the app from starting.

Rebuild and deploy: edit `config.yaml` (or bump the digest in the `Dockerfile`), open a PR (the build, `validate` and Trivy scan run on it), merge. The next backend or BFF deploy picks up the new image. No Terraform edit.

**Known, unmitigated gaps (do not assume they are solved):**
- A single low-volume request whose span count never reaches 50 depends on the 1 s `batch` timer, which a CPU-throttled instance can starve. Measured at about one loss event per 180 requests. The trace still appears in Cloud Trace; the missing part is the child spans. A `/pubsub/push` cron trigger is the typical victim.
- `retry_on_failure` is rejected by this exporter version. The Google client retries only inside the 2 s timeout; after that the batch is dropped for good.
- The queue is in memory and both services scale to zero, so a scale-down loses whatever is queued. Production can run many instances batching independently against one per-project quota; that has not been tested at scale.

## 7. Dashboards, alerts and uptime checks

`infra/terraform/modules/monitoring/` owns them. Both `envs/staging` and `envs/prod` instantiate it (`module "monitoring"`), so these are deployed. A module test alone does not prove a monitor exists; check that an environment root uses the module before saying a monitor is live.

| Alert | Signal | Default threshold |
|---|---|---|
| uptime failure (per check) | Cloud Monitoring uptime check | every 300 s |
| 5xx rate (per service) | MQL ratio on `run.googleapis.com/request_count` | > 5 % for 300 s |
| p99 latency (per service) | Cloud Run request latencies | > 2000 ms over 10 min |
| instance count stuck at max (per service) | Cloud Run instance count | at `max_instance_count` for 15 min |
| Cloud SQL disk, Cloud SQL CPU | Cloud SQL utilization | > 80 % |
| DLQ undelivered | `num_undelivered_messages` on `ikaro-.*-dlq-inspect` | > 0 for 10 min |
| ERROR log burst | `error_count` log-based metric | > 10 in 5 min |
| outbox backlog age | `outbox_backlog_age` log-based metric | oldest row older than 3 sweep intervals |
| collector export failures | `collector_export_failure` log-based metric | > 5 in 10 min |

Every policy emails the `notification_email` channel. Thresholds are module variables.

**Billing alert policies and KPI numbers *(M26-S36: the log lines are built; the alert policies and the Billing dashboard are applied to staging and triggered once before they are trusted)*.** Billing is operator-free by default, so its alerts are metric / log-based policies that fire **only after the automatic response failed**, each naming its runbook in `docs/RUNBOOKS.md` § Billing:

- webhook failure (three or more failures, any non-2xx other than `401`, within 15 minutes, or any `5xx`, on the webhook route: a count over a window, because a log-based metric cannot express "consecutive"; a BFF `401`, a wrong or rotated token or a scanner, is excluded and never pages; the signal is the `ikaro-web` Cloud Run request log, because the provider calls the web gateway, which returns the BFF's status unchanged, and the BFF logs nothing per request; or the provider queue paused and no delivery has succeeded since it was re-enabled: `billing_provider_health` with `webhookAlert: "RAISED"`);
- reconcile failing (no successful `billing_reconcile_run`, that is one with `failures = 0` (the count of every failure that fails the run, including a provider account whose pass could not be recorded, which `failed` and `selectionFailed` do not count), in 3 hours: the job is hourly, and a success line is a success whatever the redelivery count; the 24-hour leg is the suspension freeze alert, not a second policy; the policy is disabled while the reconcile job is in the paused-job list, so in production until M26-S39);
- reconcile drift (any difference in a daily `scope = FULL` pass is a warning, more than 5 in one run is critical: the alert counts the per-charge lines, `billing_reconcile_drift` for a difference reconcile corrected and `billing_reconcile_drift_unapplied` for one it cannot correct (a provider-cancelled charge still open locally), and only those with `origin: "RECONCILE_FULL"` (the run line's `drifted` is a per-run total over every scope and is not the alert's signal): the hourly at-risk pass exists to apply a payment whose webhook was missed or late, which is the automatic response working (`origin: "RECONCILE_AT_RISK"`), and the manager's return from the hosted payment page may apply one before its webhook, which is normal (`origin: "REFRESH"`); neither pages);
- reconcile truncated (`billing_reconcile_run` with `truncated = true` in three or more runs within 3 hours: the set outgrows the run limit or budget, the signal that a cursor between runs is needed);
- charge creation stuck (`billing_charge_creation_failed` with `attempts` of 3 or more: the retry runs once a day in the issue job, so that is three days; there is no "older than 1 hour" leg, which would page after the first failure, before any automatic response ran; a charge held for lack of a billing identity makes no attempt);
- dispute opened (the webhook logs a structured line when a chargeback is requested: access is unchanged, but the evidence deadline is short);
- billing job did not run (the issue, status-sweep, reminders, reconcile and daily tenant purge jobs: one log-based counter per job on its `billing_<job>_run` line, a threshold of `count < 1` over the job's period with `evaluation_missing_data = EVALUATION_MISSING_DATA_ACTIVE`, so a series that never reported or stopped reporting fires; the windows are 2 hours for the hourly jobs and 25 hours for the daily ones, because Cloud Monitoring caps an alerting policy's alignment period at 25 hours; the policy is disabled while the job is in the env root's `paused_job_keys`, because production creates all seven billing jobs (the six M26 jobs and the daily purge sweep, M27-S23) paused until the launch checks (M26-S39) enable them and staging pauses none, and a job paused on purpose must not page; right after an apply, or when a paused job is enabled, a series that has not reported yet opens its alert until its first data point arrives: on staging the hourly ones opened within about 6 minutes of the apply (13:13Z and 13:43Z, 2026-12-12) and closed about two minutes after their first point, while the daily 25-hour ones did not open in the first 40 minutes, so the first page after enabling a job is not a fault);
- missing subscription (two `billing_self_heal_repair_failed` lines for the same tenant within 3 hours, that is a tenant still without one about 90 minutes after it was created, i.e. self-heal could not create it: the 15-minute provisioning window plus the next hourly run is 75 minutes at worst, so an earlier alert would fire before self-heal has had its run; the job logs one `billing_self_heal_run` line per run with the five step results (repair, release, ambiguous creations, provider health, freeze), a `billing_self_heal_repair_failed` line per tenant it could not repair, and `billing_provider_health` per provider account, which the log-based metrics read; the billing job names are in `docs/API_CONTRACTS.md` § Billing cron triggers (UC-113, UC-114, UC-115, UC-116, UC-132, UC-139, UC-140));
- purge (M27-S23; each alert names its own `####` entry of `docs/RUNBOOKS.md` § Billing): a **dead-lettered purge message** is the "stuck" signal and pages through the shared DLQ alert (`dlq_undelivered`, which already matches every `ikaro-TenantPurge*-dlq-inspect` subscription; its documentation says not to replay a purge-job dead letter and sends a warning-e-mail dead letter to the ordinary replay), a job stranded with no dead letter is not paged (the grid shows "Sem progresso" and Retry resumes it); `billing_purge_job_failed` (a job marked `FAILED`); `billing_purge_provider_incomplete`; `billing_payment_during_purge`; `notification_purge_warning_failed` (a `WARNING`: the e-mail is retried and does not hold the purge). These four are log-based counters (a count above zero over an hour, matched on `jsonPayload.message`, `jsonPayload.event` or the message prefix, whichever is each line's contract), always enabled: the manual delete, the discard and a retry write them whatever the scheduler job does. The daily sweep's "did not run" alert is the fifth entry of the job alert above, disabled while its job is paused;
- missing platform billing template (UC-124 A1: a billing email could not be rendered; one `event: "billing_template_missing"` line fires it; money-critical, so it alerts at runtime in addition to the startup/CI checks);
- suspension freeze active (`billing_suspension_freeze` with `frozen = true`, logged on every hourly self-heal run while the freeze is on; one successful reconcile clears it).

All of these are **log-based metrics and alert policies only** (the application defines no OTel instruments of its own, § 4). The KPI numbers come from three sources: the existing drift lines (`billing_reconcile_drift` and `billing_reconcile_drift_unapplied`, one per differing charge, only the daily `RECONCILE_FULL` pass's, counted per day for the reconcile corrections tile); one source line, `billing_charge_paid`, that `ApplyChargeFactService` logs **after commit**, **at most once per state change** (a rolled-back change, a replayed delivery and a second paid fact log nothing; a process that stops between the commit and the log drops that one line, which a ratio KPI over a handful of payments a day tolerates, and exact counts would need durable emission such as an outbox, a separate decision), when a charge actually becomes `PAID` (not for a tenant with a purge requested: that payment logs `billing_payment_during_purge` instead, M27-S03b, and the tenant is never reactivated) (fields `source`: `WEBHOOK`, or `PROVIDER_READ` for reconcile, the sweep's re-read, the on-demand refresh and a cancel that found the charge paid; `kind`, `paidAt`, `appliedAt`, `lagMs` (`appliedAt − paidAt`, the number a log-based metric extracts, because it cannot subtract two timestamps), `reactivated`), which gives "paid with no manual action" (the `PROVIDER_READ` share: a high value is drift, because the webhook should have applied it) and "payment to reactivation time" (`lagMs` where `reactivated`); and one daily line, `billing_kpi_daily`, written at the tail of the reconcile job's complete FULL pass, with **rolling values computed in code** (trailing 7 days, 30 for the operator interventions) so the dashboard shows the line itself in a logs panel (a log-based distribution metric could only chart a bucket estimate of one daily value, a zero as a fraction) and never sums daily snapshots: `activeSubscriptions`, `involuntarilySuspended` and `involuntaryChurnRate` (suspended for `NON_PAYMENT` in the window and still suspended, over the subscriptions active now plus those; the status at the start of the window is not stored, so this is a documented approximation), `webhookProcessingP95Ms` (the p95 of `processed_at − received_at`: `received_at` is the instant the delivery reached the use case and `processed_at` the instant the inbox row is built, right before the apply transaction, so the span is the webhook's own processing time and the provider re-read is inside it, because the table stores no provider timestamp, so a payment-to-webhook lag is not measurable), `staleCreations` and `staleProviderCancels` (open exceptions older than 24 hours), and `operatorInterventions` / `operatorInterventionsPer100` (`billing.operator_audit` rows in 30 days over the active subscriptions). Every alert is triggered once in the story that creates it (or stated as test-only).

A missing price row (the Catalog runbook) and a live-adapter misconfiguration have **no alert policy**: CI and startup validation catch a missing price row, and a merchant profile key with no adapter is not caught at startup either: every cron job and provider-reading service looks it up with `BillingProviderRegistry.tryResolve()` and skips it with a `billing_provider_not_supported: skipped` warning (a request-path caller uses `resolve()`, which throws, and the HTTP error mapper answers it as a retryable `503 BILLING_PROVIDER_UNAVAILABLE`), so it surfaces as that warning and not as a billing alert; M26-S39 checks the live adapter is present before launch. There is no daily list for a human to work through. A dedicated **Billing dashboard** (not the Business one, whose pinned `tenant_id` filter does not apply to platform-wide numbers) shows the rolling values of the latest daily `billing_kpi_daily` line in a logs panel (operator interventions per 100 active tenants per month, from `billing.operator_audit`, target ≤ 1 once past the first launch weeks; involuntary churn, suspended for `NON_PAYMENT` and not recovered; webhook p95 lag; open exceptions older than 24 h), and charts the KPIs that come from an event stream from their own log lines, not from that one: the weekly share of charges paid with no manual action (with the paid counts by source), payment-to-reactivation time (p95) and the reconcile corrections the daily pass found, per day. The policies are applied to staging and production (2026-12-12); the ones not yet triggered once on staging before being trusted are listed in the M26-S36 story (see "Verification" below).

**Uptime checks.** Staging checks the BFF through the web host (`/v1/health/ready`, which chains to the backend's readiness, so one check covers web → BFF → backend) and the web (`/api/health/live`). The BFF's raw URL is internal-only in staging and unreachable from Google's prober. Production creates checks only when the edge is enabled (`enable_edge`), because the domains do not resolve before then and a check would fire forever.

**Dashboards.** *Engineering*: per service request rate / 5xx, p99 latency and instance count; Cloud SQL connections and CPU; Pub/Sub oldest unacked age and DLQ depth; the GMP booking-latency widget. *Business*: six log-based counters (bookings requested, approved and completed; notifications failed; customer and staff logins) with a pinned `tenant_id` dashboard filter for per-tenant drill-down; the module records that the filter control itself was not confirmed live. *Billing*: the weekly provider-read share of paid charges (a ratio of two series of one log-based metric), the paid counts by source, the payment-to-reactivation p95, the reconcile differences the daily pass found, per day, the webhook deliveries, a logs panel with the daily `billing_kpi_daily` lines, the tenant purge runs per day, the purge signals per day and the purge DLQ depth (M27-S23), and the billing alert states, on the third dashboard of the module (`Ikaro <env> — Billing`).

**Verification.** MQL and log-filter strings are validated by Cloud Monitoring's API, not by `terraform validate` or an offline `terraform test`. Apply to staging and trigger the condition before trusting a new alert; `docs/RUNBOOKS.md` § Simulate an incident (verify alerts) is the tested procedure. A new log-based metric can take up to 10 minutes to become queryable by alert policies, which is why the module waits after creating them.

## 8. Cloud Run constraints and debugging missing telemetry

Cloud Run allocates CPU only while a request is being handled (`cpu-throttling: true`). Timer-driven work, including the collector's `batch` flush and the metric reader's 60 s tick, can be delayed or skipped on an idle instance, sidecars included. Treat this as a risk to verify with evidence, not as a universal explanation.

Before naming a root cause for missing telemetry:

1. Inspect app and collector exporter errors (`diag` WARN output, collector stderr).
2. Check the Cloud Monitoring quota metrics for Cloud Trace (`serviceruntime.googleapis.com/quota/exceeded`); a burst-rate calculation is not evidence.
3. Verify sampler decisions and parent context (the largest real loss was a sampling bug, not a transport problem).
4. Check that the collector pipeline matches what the SDK sends (§4).
5. Check the Cloud Trace API directly rather than the Console, and compare against the collector's own `debug` exporter output.

The measurement playbook (how to count lost traces, how to read what the collector received, what was already ruled out) is in `infra/docker/otel-collector/README.md`; the durable rules are in `docs/ENGINEERING_RULES_INFRA.md` § Cloud Run CPU throttling.

## 9. Local development

`APP_ENV=local` (also CI) leaves the SDK off, so there is nothing to run for ordinary development and no failed-export noise. There is no supported local Grafana/Loki/Prometheus stack.

To debug telemetry locally, run a collector with `infra/docker/otel-collector/config.yaml` adapted to a `debug` exporter, set `OTEL_SDK_DISABLED=false`, and start the app. Starting application stacks or browsers for verification needs explicit user approval under `.copilot/context.md`.

## 10. Where a change belongs

| I want to… | Change | Also |
|---|---|---|
| add a span attribute | `ITracingPort.setActiveSpanAttributes()` at the point the value is known | never read `RequestContext` from shared infrastructure; interceptors do not run for guard-rejected requests, so use middleware for anything that must exist there |
| add a log line a monitor depends on | `AppLogger` call | add the metric or alert in `modules/monitoring`, and record the exact message in §5's table |
| add an alert or dashboard tile | `infra/terraform/modules/monitoring/main.tf` | test it live (§7); update the §7 table |
| add an application metric | an OTel instrument, which needs a collector metrics pipeline (already present) | check cumulative temporality and `concurrencyLimit`; do not add `tenant_id` as a label |
| change the sampling ratio | `OTEL_TRACES_SAMPLER_ARG` in the environment root | keep the explicit parent-not-sampled overrides |
| change backend vendor | the exporter block in `config.yaml`, and `gcp-log-vendor-formatter.ts` | no application change |
| trace through a new async boundary | `injectContext()` on the producer, `runWithExtractedContext()` and `startActiveSpan()` on the consumer | give every dispatcher branch its own span |

## 11. Canonical references

- Collector operation, image lifecycle and trace-loss playbook: `infra/docker/otel-collector/README.md`
- Instrumentation invariants and incident lessons: `docs/ENGINEERING_RULES_INFRA.md` § Cloud Run CPU throttling
- Terraform monitoring resources and their tests: `infra/terraform/modules/monitoring/`
- Alert verification procedure: `docs/RUNBOOKS.md` § Simulate an incident (verify alerts)
- Deployment lifecycle: `docs/RELEASE_LIFECYCLE_OPERATIONS.md`
- Design decisions D9 and the vendor-lock-in guardrails: `plan/M17-CLOUD-DEPLOY.md`
- Current workflows: `.github/workflows/`
