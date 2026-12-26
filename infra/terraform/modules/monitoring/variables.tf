variable "billing_creation_stuck_attempts" {
  description = "Failed provider-creation attempts of one charge at which the billing charge-creation-stuck alert fires. The creation retry runs once a day (the issue job), so 3 is three days; there is deliberately no \"older than 1 hour\" leg, which would page after the first failure, before any automatic response ran (M26-S36)."
  type        = number
  default     = 3

  validation {
    condition     = var.billing_creation_stuck_attempts >= 1
    error_message = "billing_creation_stuck_attempts must be at least 1 — 0 would match every failed creation attempt line."
  }
}

variable "billing_daily_job_window_seconds" {
  description = "How long a daily billing job (issue charges, reminders) may write no per-run line before the billing-job-did-not-run alert fires. Cloud Monitoring caps an alerting policy's alignment period at 25 hours (90000 s), so a job that runs every 24 hours gets 25 hours, not more."
  type        = number
  default     = 90000

  validation {
    condition     = var.billing_daily_job_window_seconds >= 3600 && var.billing_daily_job_window_seconds <= 90000
    error_message = "billing_daily_job_window_seconds must be between 3600 and 90000 (25 h): Cloud Monitoring rejects a longer alignment period on an alerting policy."
  }
}

variable "billing_drift_critical_threshold" {
  description = "Number of charges differing from the provider within an hour (the reconcile job is hourly, so one run) above which the critical drift alert fires. Any single difference already fires the warning one."
  type        = number
  default     = 5

  validation {
    condition     = var.billing_drift_critical_threshold >= 1
    error_message = "billing_drift_critical_threshold must be at least 1 — the warning alert already covers a single difference."
  }
}

variable "billing_hourly_job_window_seconds" {
  description = "How long an hourly billing job (status sweep, reconcile) may write no per-run line before the billing-job-did-not-run alert fires, and the window of the webhook queue-paused leg (self-heal is hourly too). Two hours leaves one missed run of slack."
  type        = number
  default     = 7200

  validation {
    condition     = var.billing_hourly_job_window_seconds >= 3600 && var.billing_hourly_job_window_seconds <= 90000
    error_message = "billing_hourly_job_window_seconds must be between 3600 and 90000 (25 h): Cloud Monitoring rejects a longer alignment period on an alerting policy."
  }
}

variable "billing_missing_subscription_failures" {
  description = "Self-heal repair failures for the same tenant within billing_reconcile_failing_window_seconds at which the missing-subscription alert fires. Two hourly runs is about 90 minutes after the tenant was created: an earlier alert would fire before self-heal has had its run."
  type        = number
  default     = 2

  validation {
    condition     = var.billing_missing_subscription_failures >= 1
    error_message = "billing_missing_subscription_failures must be at least 1."
  }
}

variable "billing_paused_scheduler_jobs" {
  description = "Names of the Cloud Scheduler jobs this environment creates paused (the same list the env root passes to modules/scheduler as paused_job_keys; production pauses every billing job until M26-S39, and staging pauses only the tenant purge sweep until M27-S25b). The billing-job-did-not-run alert and the reconcile-failing alert of a job in this list are disabled, so a job paused on purpose never pages; the operational purge alerts stay enabled whatever the list holds. One list, one switch: enabling a job and its alert is a single edit in the env root."
  type        = list(string)
  default     = []
}

variable "billing_reconcile_failing_window_seconds" {
  description = "Window of the reconcile-failing alert (no successful reconcile run in this long: the job is hourly, so 3 hours is three missed or failed runs), of the reconcile-truncated alert and of the per-tenant missing-subscription count."
  type        = number
  default     = 10800

  validation {
    condition     = var.billing_reconcile_failing_window_seconds >= 3600 && var.billing_reconcile_failing_window_seconds <= 90000
    error_message = "billing_reconcile_failing_window_seconds must be between 3600 and 90000 (25 h): Cloud Monitoring rejects a longer alignment period on an alerting policy."
  }
}

variable "billing_reconcile_truncated_threshold" {
  description = "Truncated reconcile runs within billing_reconcile_failing_window_seconds at which the truncation warning fires. A truncated run advances nothing and there is no cursor between runs, so a set that keeps outgrowing the run limit or budget is the signal that a cursor must be added."
  type        = number
  default     = 3

  validation {
    condition     = var.billing_reconcile_truncated_threshold >= 1
    error_message = "billing_reconcile_truncated_threshold must be at least 1."
  }
}

variable "billing_webhook_failure_threshold" {
  description = "Provider webhook deliveries answered non-2xx (other than 401, which is a wrong or rotated token and never pages) within billing_webhook_failure_window_seconds at which the webhook-failure alert fires. A count over a window, because a log-based metric cannot express \"consecutive\"; any 5xx fires it on its own."
  type        = number
  default     = 3

  validation {
    condition     = var.billing_webhook_failure_threshold >= 1
    error_message = "billing_webhook_failure_threshold must be at least 1."
  }
}

variable "billing_webhook_failure_window_seconds" {
  description = "Window of the webhook failure count and of the any-5xx leg. 15 minutes."
  type        = number
  default     = 900

  validation {
    condition     = var.billing_webhook_failure_window_seconds >= 60 && var.billing_webhook_failure_window_seconds <= 90000
    error_message = "billing_webhook_failure_window_seconds must be between 60 and 90000 (25 h): Cloud Monitoring rejects a longer alignment period on an alerting policy."
  }
}

variable "cloud_run_services" {
  description = "Map of logical service name (backend/bff/web) -> { service_name, max_instance_count }. Drives the 5xx-rate, p99-latency, and instance-count-stuck-at-max alert policies generically, and the dashboard's per-service tiles — this module never hardcodes a service name itself."
  type = map(object({
    service_name       = string
    max_instance_count = number
  }))
}

variable "collector_export_failure_threshold" {
  description = "Number of otel-collector 'Exporting failed. Dropping data.' log lines within a 10-minute window that trigger the alert. Confirmed live baseline (2026-08-06, M17-S34 follow-up): ~2 events / 363 requests / ~2h — this threshold is a starting point meant to catch a *change* from that baseline, not the baseline itself. Revisit once more live data accumulates."
  type        = number
  default     = 5
}

variable "database_instance_name" {
  description = "Cloud SQL instance name (modules/database's instance_name output) for the disk/CPU alert policies. Empty string skips both — staging always has a database; prod's is count-gated on enable_database until S37, so an empty string here means \"no database yet, skip these alerts\" rather than a hard failure."
  type        = string
  default     = ""
}

variable "dlq_subscription_pattern" {
  description = "Regex (Cloud Monitoring's monitoring.regex.full_match) matching every DLQ inspect subscription's ID, so the DLQ-depth alert covers every DLQ from S19's generated catalog without this module needing to parse infra/terraform/pubsub-catalog.json itself — the naming convention (ikaro-<event>-<consumer>-dlq-inspect, set by modules/pubsub) is the single source of truth this regex depends on instead."
  type        = string
  default     = "ikaro-.*-dlq-inspect"
}

variable "environment" {
  description = "Deployment environment (staging or prod)"
  type        = string

  validation {
    condition     = contains(["staging", "prod"], var.environment)
    error_message = "Environment must be \"staging\" or \"prod\"."
  }
}

variable "error_burst_threshold" {
  description = "Number of severity=ERROR log entries (summed across backend+bff+web) within a 5-minute window that triggers the ERROR-burst alert. Starting baseline, not empirically tuned yet — revisit once real traffic gives a real error-rate baseline to calibrate against."
  type        = number
  default     = 10
}

variable "error_rate_5xx_duration_seconds" {
  description = "How long the 5xx ratio must stay above error_rate_5xx_threshold before the alert fires (cross-tool review finding, 2026-08-08: at this project's low pre-launch traffic volume, a single 5-minute window with e.g. 1 failing request out of 2 total already crosses a 5% ratio — a genuine false-positive risk the story's own MQL design didn't account for). Requiring the ratio to stay elevated across multiple consecutive alignment windows, not just one sparse sample, filters that out without needing a request-volume floor in the MQL itself."
  type        = number
  default     = 300
}

variable "error_rate_5xx_threshold" {
  description = "5xx response ratio (0-1 fraction) above which the alert fires. Story default: 5%."
  type        = number
  default     = 0.05
}

variable "labels" {
  description = "Common labels applied to every resource that supports them"
  type        = map(string)
  default     = {}
}

variable "notification_email" {
  description = "Email address for Cloud Monitoring alert notifications. Value never committed — gitignored local.auto.tfvars locally, the NOTIFICATION_EMAIL repository secret in the pipeline (S24, same treatment as iam_admin_user)."
  type        = string
  sensitive   = true

  # Both env roots default this to "" (matching iam_admin_user's
  # never-committed pattern) — without this validation, an apply that
  # forgot to set TF_VAR_notification_email would plan cleanly and only
  # fail once it reaches Cloud Monitoring's API, aborting the whole module
  # since every alert policy references this channel (cross-tool review
  # finding, 2026-08-08).
  validation {
    condition     = can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.notification_email))
    error_message = "notification_email must be a non-empty email address — set TF_VAR_notification_email (pipeline: the NOTIFICATION_EMAIL GitHub repository Secret)."
  }
}

variable "p99_latency_threshold_ms" {
  description = "p99 request latency in milliseconds above which the alert fires. Story default: 2000ms (2s)."
  type        = number
  default     = 2000
}

variable "outbox_sweep_interval_seconds" {
  description = "The outbox relay's own sweep interval in seconds (module.scheduler's outbox_relay_schedule expressed as a number — the cron string and this alert threshold aren't mechanically linked, so keep them in sync manually if the schedule ever changes). Backs the outbox-backlog-age alert threshold (3x this value, TD24-S05 cross-reference)."
  type        = number
  default     = 300
}

variable "project_id" {
  description = "GCP project ID the resources are created in"
  type        = string
}

variable "region" {
  description = "GCP region for regional resources"
  type        = string
  default     = "southamerica-east1"
}

variable "runbook_base_url" {
  description = "URL of docs/RUNBOOKS.md on the default branch, without an anchor. Every billing alert body links `<this>#<heading-slug>` to its own `####` runbook entry; the repository is public, so the link resolves for the on-call reader."
  type        = string
  default     = "https://github.com/lmmoreira/ikaro/blob/main/docs/RUNBOOKS.md"

  validation {
    condition     = startswith(var.runbook_base_url, "https://") && !strcontains(var.runbook_base_url, "#")
    error_message = "runbook_base_url must be an https URL without an anchor: each alert appends its own."
  }
}

variable "sql_cpu_threshold" {
  description = "Cloud SQL CPU utilization (0-1 fraction) above which the alert fires."
  type        = number
  default     = 0.8

  validation {
    condition     = var.sql_cpu_threshold > 0 && var.sql_cpu_threshold <= 1
    error_message = "sql_cpu_threshold is a fraction in (0, 1] — a value like 80 would silently create an alert that never fires."
  }
}

variable "sql_disk_threshold" {
  description = "Cloud SQL disk utilization (0-1 fraction) above which the alert fires."
  type        = number
  default     = 0.8

  validation {
    condition     = var.sql_disk_threshold > 0 && var.sql_disk_threshold <= 1
    error_message = "sql_disk_threshold is a fraction in (0, 1] — a value like 80 would silently create an alert that never fires."
  }
}

variable "uptime_check_period_seconds" {
  description = "Uptime check interval. 300s (5 min) chosen 2026-08-08: at this project's traffic volume the cost delta vs. 60s is effectively $0 either way (both stay inside GCP's free tier — 2,000,000 requests, 180,000 vCPU-s, 360,000 GiB-s/month), so the real tradeoff is detection latency vs. check volume/log noise. 5 min still comfortably beats Cloud Run's idle-to-scale-down window, so cold-start masking for real users is unaffected. Must be one of GCP's allowed values."
  type        = number
  default     = 300

  validation {
    condition     = contains([60, 300, 600, 900], var.uptime_check_period_seconds)
    error_message = "GCP uptime checks only accept a period of 60, 300, 600, or 900 seconds."
  }
}

variable "uptime_checks" {
  description = "Map of check name -> { host, path, use_ssl } to create an uptime check + matching failure alert for. Env roots build this map from their own service URIs/domains (staging: run.app hosts; prod: bff.ikaro.online/ikaro.online, only once DNS resolves — see envs/prod/main.tf's enable_edge gating) so this module stays domain-agnostic. An empty map creates nothing — used by prod before S37's edge apply, when the target domains don't resolve yet and an uptime check against them would immediately and perpetually fail."
  type = map(object({
    host    = string
    path    = string
    use_ssl = bool
  }))
  default = {}
}
