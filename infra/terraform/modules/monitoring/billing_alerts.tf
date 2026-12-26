# Billing alert policies, log-based metrics and the Billing dashboard (M26-S36, PR2).
#
# Billing is operator-free by default: a person is paged only after the automatic response failed,
# and every alert body links to its own `####` heading in docs/RUNBOOKS.md § Billing. Everything
# here is a log-based metric over a line the backend already writes (docs/OBSERVABILITY_STRATEGY.md
# § 5, "Log lines other things depend on"): the application defines no OTel instrument of its own.
# The webhook signal reads the `ikaro-web` Cloud Run request log, because the provider calls the web
# gateway, which returns the BFF's status unchanged, and the BFF logs nothing per request.
#
# Cloud Monitoring's live API accepts only COMPARISON_GT and COMPARISON_LT on a threshold condition
# (infra/terraform/README.md § Gotchas: Terraform's schema lists all six and `terraform validate` passes),
# so a count of "N or more" is written `> N - 1`; the display names and descriptions keep the "N or more".
#
# Like every filter and dashboard string in this module, the strings below are validated server-side
# by Cloud Monitoring, not by `terraform validate` or `terraform test`: apply to staging and trigger
# each alert once before trusting it (docs/RUNBOOKS.md § Simulate an incident, step 8).
#
# Two shapes differ from the rest of the module: the five "billing job did not run" and the four
# purge-signal metric and policy pairs are `for_each` over locals maps, because each is a set of
# resources that differ in only a few values.

locals {
  billing_web_service = var.cloud_run_services["web"].service_name

  # The `####` heading of each runbook in docs/RUNBOOKS.md § Billing → Alert runbooks, as GitHub's
  # slug. An alert body names its entry and links it (the repository is public).
  billing_runbook_slugs = {
    webhook           = "webhook"
    reconcile_failing = "reconcile-failing"
    reconcile_trunc   = "reconcile-truncated"
    drift             = "drift"
    creation_stuck    = "charge-creation"
    missing_sub       = "provisioned-but-no-subscription"
    freeze            = "suspension-freeze-active"
    missing_template  = "billing-email-not-received"
    dispute_opened    = "dispute-opened"
    job_did_not_run   = "billing-job-did-not-run"
    # The four operational purge signals (M27-S23), one `####` heading each in docs/RUNBOOKS.md.
    purge_job_failed          = "purge-job-failed-or-stalled"
    purge_provider_incomplete = "purge-provider-incomplete"
    payment_during_purge      = "payment-during-a-purge"
    purge_warning_failed      = "purge-warning-email-failed"
  }
  billing_runbook_links = {
    for key, slug in local.billing_runbook_slugs : key => "${var.runbook_base_url}#${slug}"
  }

  # The five jobs the "did not run" alert covers. `window` is the job's period plus slack: Cloud
  # Monitoring caps an alerting policy's alignment period at 25 hours, so a daily job gets 25 h.
  # The policy is disabled while the job is in the env root's `paused_job_keys` (production keeps
  # every billing job paused until M26-S39, staging keeps the tenant purge sweep paused until
  # M27-S25b), so a job paused on purpose never pages.
  billing_job_alerts = {
    issue = {
      scheduler_job = "ikaro-cron-billing-issue-charges"
      message       = "billing_issue_charges_run"
      window        = var.billing_daily_job_window_seconds
      title         = "issue charges (daily)"
    }
    sweep = {
      scheduler_job = "ikaro-cron-billing-status-sweep"
      message       = "billing_status_sweep_run"
      window        = var.billing_hourly_job_window_seconds
      title         = "status sweep (hourly)"
    }
    reminders = {
      scheduler_job = "ikaro-cron-billing-reminders"
      message       = "billing_reminders_run"
      window        = var.billing_daily_job_window_seconds
      title         = "dunning reminders (daily)"
    }
    reconcile = {
      scheduler_job = "ikaro-cron-billing-reconcile"
      message       = "billing_reconcile_run"
      window        = var.billing_hourly_job_window_seconds
      title         = "reconcile (hourly)"
    }
    # The daily purge sweep (M27-S23). The run line is logged even when the run failed, so a missing
    # line means the handler never ran. Paused in both environments until its activation stories.
    purge = {
      scheduler_job = "ikaro-cron-billing-tenant-purge"
      message       = "billing_tenant_purge_run"
      window        = var.billing_daily_job_window_seconds
      title         = "tenant purge (daily)"
    }
  }

  # The operational purge signals (M27-S23): one log line each, one metric and one policy each. They
  # stay enabled while the sweep's scheduler job is paused: the manual delete, the discard and a
  # retry run whatever the cron does, so a failure there must page. A line is matched by the field
  # that is its contract: `message` when the message is the bare name, `event` when the message
  # carries a sentence after it, and the name prefix of the message for the one line with neither.
  billing_purge_alerts = {
    job_failed = {
      title       = "job failed"
      filter      = "resource.type=\"cloud_run_revision\" AND jsonPayload.message=\"billing_purge_job_failed\""
      description = "A tenant purge job was marked FAILED (billing_purge_job_failed: tenantId, purgeJobId, participant, a short code and the constraint name, never the exception)."
      condition   = "A purge job was marked FAILED"
      body        = "A tenant purge job was marked FAILED: a participant hit a permanent error (the line names the participant and a short code; the exception is in that participant's own error log). Nothing retries it by itself: fix the cause, then retry from the grid or the operator script. A dead-lettered purge message pages through the shared DLQ alert and has the same runbook."
      runbook     = "purge_job_failed"
      severity    = null
    }
    provider_incomplete = {
      title       = "provider incomplete"
      filter      = "resource.type=\"cloud_run_revision\" AND jsonPayload.event=\"billing_purge_provider_incomplete\""
      description = "A purge's PROVIDER step completed with charges still open at the provider (billing_purge_provider_incomplete: found, cancelled, paid, unresolved)."
      condition   = "A purge's provider step finished with unresolved charges"
      body        = "The PROVIDER step of a tenant purge completed with charges still open at the provider (paid, ambiguous or not cancelled). The erasure goes on, but an operator must reconcile and cancel them by hand in the provider dashboard."
      runbook     = "purge_provider_incomplete"
      severity    = null
    }
    payment_during_purge = {
      title       = "payment during a purge"
      filter      = "resource.type=\"cloud_run_revision\" AND jsonPayload.message:\"billing_payment_during_purge\""
      description = "A payment landed after a tenant's purge was requested (billing_payment_during_purge: the message carries a sentence after the name, so it is matched by its prefix)."
      condition   = "A payment landed during a purge"
      body        = "A payment landed after a tenant's purge was requested. It is recorded and the purge continues; Ikaro performs no refunds, so an operator returns the money by hand from the provider dashboard."
      runbook     = "payment_during_purge"
      severity    = null
    }
    warning_failed = {
      title       = "warning e-mail failed"
      filter      = "resource.type=\"cloud_run_revision\" AND jsonPayload.event=\"notification_purge_warning_failed\""
      description = "The seven-day purge warning e-mail failed to send (notification_purge_warning_failed: the `event` field is the contract, the message text differs)."
      condition   = "The purge warning e-mail failed"
      body        = "The seven-day purge warning e-mail failed to send. Pub/Sub retries it, and it does not hold the purge, so check the notification log and, if the tenant must not be purged yet, set it exempt."
      runbook     = "purge_warning_failed"
      severity    = "WARNING"
    }
  }

  # Every subscription of a purge topic: the shared DLQ alert (modules/monitoring main.tf) already
  # matches them all, so there is no purge policy; the dashboard tile reads the same subscriptions.
  billing_purge_dlq_pattern = "ikaro-(TenantPurge.*|cron-billing-tenant-purge-.*)-dlq-inspect"

  # The metrics an alert policy reads: the time_sleep in main.tf waits for each of them, because an
  # alert created in the same apply as its metric can 404 for up to ten minutes.
  billing_alert_metric_triggers = merge(
    {
      billing_webhook_failure_id       = google_logging_metric.billing_webhook_failure.id
      billing_webhook_5xx_id           = google_logging_metric.billing_webhook_5xx.id
      billing_webhook_queue_paused_id  = google_logging_metric.billing_webhook_queue_paused.id
      billing_reconcile_success_id     = google_logging_metric.billing_reconcile_success.id
      billing_reconcile_truncated_id   = google_logging_metric.billing_reconcile_truncated.id
      billing_reconcile_drift_id       = google_logging_metric.billing_reconcile_drift.id
      billing_charge_creation_stuck_id = google_logging_metric.billing_charge_creation_stuck.id
      billing_missing_subscription_id  = google_logging_metric.billing_missing_subscription.id
      billing_suspension_freeze_id     = google_logging_metric.billing_suspension_freeze.id
      billing_template_missing_id      = google_logging_metric.billing_template_missing.id
      billing_dispute_opened_id        = google_logging_metric.billing_dispute_opened.id
    },
    { for key, metric in google_logging_metric.billing_job_run : "billing_job_run_${key}_id" => metric.id },
    { for key, metric in google_logging_metric.billing_purge_signal : "billing_purge_signal_${key}_id" => metric.id },
  )

  billing_metric_type_prefix = "logging.googleapis.com/user"
}

# ---------------------------------------------------------------------------
# Webhook failure: the web gateway's request log for the provider's route
# ---------------------------------------------------------------------------

resource "google_logging_metric" "billing_webhook_failure" {
  project     = var.project_id
  name        = "ikaro-${var.environment}-billing-webhook-failure"
  description = "Provider webhook deliveries answered non-2xx other than 401 (a wrong or rotated token is a 401 and never pages), read from the ikaro-web Cloud Run request log."
  filter = join(" AND ", [
    "resource.type=\"cloud_run_revision\"",
    "resource.labels.service_name=\"${local.billing_web_service}\"",
    "logName:\"run.googleapis.com%2Frequests\"",
    "httpRequest.requestUrl:\"/v1/public/billing/webhooks/asaas\"",
    "httpRequest.status>=300",
    "httpRequest.status!=401",
  ])

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }
}

resource "google_logging_metric" "billing_webhook_5xx" {
  project     = var.project_id
  name        = "ikaro-${var.environment}-billing-webhook-5xx"
  description = "Provider webhook deliveries answered 5xx (the gateway answers 502 when its upstream is down), read from the ikaro-web Cloud Run request log."
  filter = join(" AND ", [
    "resource.type=\"cloud_run_revision\"",
    "resource.labels.service_name=\"${local.billing_web_service}\"",
    "logName:\"run.googleapis.com%2Frequests\"",
    "httpRequest.requestUrl:\"/v1/public/billing/webhooks/asaas\"",
    "httpRequest.status>=500",
  ])

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }
}

resource "google_logging_metric" "billing_webhook_ok" {
  project     = var.project_id
  name        = "ikaro-${var.environment}-billing-webhook-ok"
  description = "Provider webhook deliveries answered 2xx, for the Billing dashboard."
  filter = join(" AND ", [
    "resource.type=\"cloud_run_revision\"",
    "resource.labels.service_name=\"${local.billing_web_service}\"",
    "logName:\"run.googleapis.com%2Frequests\"",
    "httpRequest.requestUrl:\"/v1/public/billing/webhooks/asaas\"",
    "httpRequest.status>=200",
    "httpRequest.status<300",
  ])

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }
}

resource "google_logging_metric" "billing_webhook_queue_paused" {
  project     = var.project_id
  name        = "ikaro-${var.environment}-billing-webhook-queue-paused"
  description = "Hourly self-heal runs that found the provider's webhook queue paused with no delivery since it was re-enabled (billing_provider_health with webhookAlert RAISED)."
  filter      = "resource.type=\"cloud_run_revision\" AND jsonPayload.message=\"billing_provider_health\" AND jsonPayload.webhookAlert=\"RAISED\""

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }
}

resource "google_monitoring_alert_policy" "billing_webhook_failure" {
  project      = var.project_id
  display_name = "Ikaro ${var.environment} — billing webhook failure"
  combiner     = "OR"

  depends_on = [time_sleep.log_metric_propagation]

  conditions {
    display_name = "Non-2xx (other than 401) on the webhook route, ${var.billing_webhook_failure_threshold} or more in ${var.billing_webhook_failure_window_seconds / 60} min"

    condition_threshold {
      filter = join(" AND ", [
        "resource.type=\"cloud_run_revision\"",
        "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_webhook_failure.name}\"",
      ])
      comparison      = "COMPARISON_GT"
      threshold_value = var.billing_webhook_failure_threshold - 1
      duration        = "0s"

      aggregations {
        alignment_period     = "${var.billing_webhook_failure_window_seconds}s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  conditions {
    display_name = "Any 5xx on the webhook route"

    condition_threshold {
      filter = join(" AND ", [
        "resource.type=\"cloud_run_revision\"",
        "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_webhook_5xx.name}\"",
      ])
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"

      aggregations {
        alignment_period     = "${var.billing_webhook_failure_window_seconds}s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  conditions {
    display_name = "Provider webhook queue paused and no delivery since it was re-enabled"

    condition_threshold {
      filter = join(" AND ", [
        "resource.type=\"cloud_run_revision\"",
        "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_webhook_queue_paused.name}\"",
      ])
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"

      aggregations {
        alignment_period     = "${var.billing_hourly_job_window_seconds}s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.email.id]
  user_labels           = var.labels

  documentation {
    content   = "Billing webhook failure: the provider's deliveries are failing (${var.billing_webhook_failure_threshold} or more non-2xx other than 401 in ${var.billing_webhook_failure_window_seconds / 60} min, any 5xx, or the provider paused its queue). A 401 (wrong or rotated token, a scanner) never pages. Runbook: ${local.billing_runbook_links.webhook}"
    mime_type = "text/markdown"
  }
}

# ---------------------------------------------------------------------------
# Reconcile: failing, truncated, drift
# ---------------------------------------------------------------------------

resource "google_logging_metric" "billing_reconcile_success" {
  project     = var.project_id
  name        = "ikaro-${var.environment}-billing-reconcile-success"
  description = "Reconcile runs that failed nothing (billing_reconcile_run with failures 0, any scope). `failures` counts every failure that fails the run, including a provider account whose pass could not be recorded."
  filter      = "resource.type=\"cloud_run_revision\" AND jsonPayload.message=\"billing_reconcile_run\" AND jsonPayload.failures=0"

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }
}

resource "google_monitoring_alert_policy" "billing_reconcile_failing" {
  project      = var.project_id
  display_name = "Ikaro ${var.environment} — billing reconcile failing"
  combiner     = "OR"
  enabled      = !contains(var.billing_paused_scheduler_jobs, local.billing_job_alerts.reconcile.scheduler_job)

  depends_on = [time_sleep.log_metric_propagation]

  conditions {
    display_name = "No successful reconcile run in ${var.billing_reconcile_failing_window_seconds / 3600} h"

    condition_threshold {
      filter = join(" AND ", [
        "resource.type=\"cloud_run_revision\"",
        "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_reconcile_success.name}\"",
      ])
      comparison      = "COMPARISON_LT"
      threshold_value = 1
      # evaluationMissingData is ignored with a zero duration (Cloud Monitoring alertPolicies API).
      duration                = "60s"
      evaluation_missing_data = "EVALUATION_MISSING_DATA_ACTIVE"

      aggregations {
        alignment_period     = "${var.billing_reconcile_failing_window_seconds}s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.email.id]
  user_labels           = var.labels

  documentation {
    content   = "Billing reconcile is failing: no successful reconcile run in ${var.billing_reconcile_failing_window_seconds / 3600} h (the job is hourly). The 24 h-without-a-success leg is the suspension freeze alert. Runbook: ${local.billing_runbook_links.reconcile_failing}"
    mime_type = "text/markdown"
  }
}

resource "google_logging_metric" "billing_reconcile_truncated" {
  project     = var.project_id
  name        = "ikaro-${var.environment}-billing-reconcile-truncated"
  description = "Reconcile runs that hit the run limit or budget with rows left (billing_reconcile_run with truncated true)."
  filter      = "resource.type=\"cloud_run_revision\" AND jsonPayload.message=\"billing_reconcile_run\" AND jsonPayload.truncated=true"

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }
}

resource "google_monitoring_alert_policy" "billing_reconcile_truncated" {
  project      = var.project_id
  display_name = "Ikaro ${var.environment} — billing reconcile truncated"
  combiner     = "OR"
  severity     = "WARNING"

  depends_on = [time_sleep.log_metric_propagation]

  conditions {
    display_name = "${var.billing_reconcile_truncated_threshold} or more truncated reconcile runs in ${var.billing_reconcile_failing_window_seconds / 3600} h"

    condition_threshold {
      filter = join(" AND ", [
        "resource.type=\"cloud_run_revision\"",
        "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_reconcile_truncated.name}\"",
      ])
      comparison      = "COMPARISON_GT"
      threshold_value = var.billing_reconcile_truncated_threshold - 1
      duration        = "0s"

      aggregations {
        alignment_period     = "${var.billing_reconcile_failing_window_seconds}s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.email.id]
  user_labels           = var.labels

  documentation {
    content   = "Billing reconcile keeps being truncated: the set to read outgrew the run limit or budget, the signal that a cursor between runs is needed. Runbook: ${local.billing_runbook_links.reconcile_trunc}"
    mime_type = "text/markdown"
  }
}

resource "google_logging_metric" "billing_reconcile_drift" {
  project     = var.project_id
  name        = "ikaro-${var.environment}-billing-reconcile-drift"
  description = "Charges the reconcile job found differing from the provider: corrected ones (billing_reconcile_drift) and ones it cannot correct (billing_reconcile_drift_unapplied), one line each. Only the daily FULL pass counts (origin RECONCILE_FULL): the hourly at-risk pass exists to apply a payment whose webhook was missed or late, which is the automatic response working, and a manager's return from the hosted payment page may beat the webhook, which is normal. Neither pages."
  filter      = "resource.type=\"cloud_run_revision\" AND (jsonPayload.message=\"billing_reconcile_drift\" OR jsonPayload.message=\"billing_reconcile_drift_unapplied\") AND jsonPayload.origin=\"RECONCILE_FULL\""

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }
}

resource "google_monitoring_alert_policy" "billing_reconcile_drift_warning" {
  project      = var.project_id
  display_name = "Ikaro ${var.environment} — billing reconcile drift (warning)"
  combiner     = "OR"
  severity     = "WARNING"

  depends_on = [time_sleep.log_metric_propagation]

  conditions {
    display_name = "Any charge differing from the provider in an hour"

    condition_threshold {
      filter = join(" AND ", [
        "resource.type=\"cloud_run_revision\"",
        "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_reconcile_drift.name}\"",
      ])
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"

      aggregations {
        alignment_period     = "3600s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.email.id]
  user_labels           = var.labels

  documentation {
    content   = "Billing reconcile found a charge that differs from the provider (corrected, or one it cannot correct): a webhook was missed or applied out of order. Runbook: ${local.billing_runbook_links.drift}"
    mime_type = "text/markdown"
  }
}

resource "google_monitoring_alert_policy" "billing_reconcile_drift_critical" {
  project      = var.project_id
  display_name = "Ikaro ${var.environment} — billing reconcile drift (critical)"
  combiner     = "OR"
  severity     = "CRITICAL"

  depends_on = [time_sleep.log_metric_propagation]

  conditions {
    display_name = "More than ${var.billing_drift_critical_threshold} differing charges in an hour"

    condition_threshold {
      filter = join(" AND ", [
        "resource.type=\"cloud_run_revision\"",
        "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_reconcile_drift.name}\"",
      ])
      comparison      = "COMPARISON_GT"
      threshold_value = var.billing_drift_critical_threshold
      duration        = "0s"

      aggregations {
        alignment_period     = "3600s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.email.id]
  user_labels           = var.labels

  documentation {
    content   = "Billing reconcile found more than ${var.billing_drift_critical_threshold} charges differing from the provider within an hour (the job is hourly, so this is one run): the webhook path is probably broken. Runbook: ${local.billing_runbook_links.drift}"
    mime_type = "text/markdown"
  }
}

# ---------------------------------------------------------------------------
# Charge creation stuck, missing subscription, suspension freeze
# ---------------------------------------------------------------------------

resource "google_logging_metric" "billing_charge_creation_stuck" {
  project     = var.project_id
  name        = "ikaro-${var.environment}-billing-charge-creation-stuck"
  description = "Provider charge creations that failed for the Nth time (billing_charge_creation_failed with attempts at or above the stuck threshold)."
  filter      = "resource.type=\"cloud_run_revision\" AND jsonPayload.message:\"billing_charge_creation_failed\" AND jsonPayload.attempts>=${var.billing_creation_stuck_attempts}"

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }
}

resource "google_monitoring_alert_policy" "billing_charge_creation_stuck" {
  project      = var.project_id
  display_name = "Ikaro ${var.environment} — billing charge creation stuck"
  combiner     = "OR"

  depends_on = [time_sleep.log_metric_propagation]

  conditions {
    display_name = "A creation attempt failed for the ${var.billing_creation_stuck_attempts}th time"

    condition_threshold {
      filter = join(" AND ", [
        "resource.type=\"cloud_run_revision\"",
        "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_charge_creation_stuck.name}\"",
      ])
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"

      aggregations {
        alignment_period     = "3600s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.email.id]
  user_labels           = var.labels

  documentation {
    content   = "A charge could not be created at the provider after ${var.billing_creation_stuck_attempts} attempts (the retry runs once a day, so that is ${var.billing_creation_stuck_attempts} days). Runbook: ${local.billing_runbook_links.creation_stuck}"
    mime_type = "text/markdown"
  }
}

resource "google_logging_metric" "billing_missing_subscription" {
  project     = var.project_id
  name        = "ikaro-${var.environment}-billing-missing-subscription"
  description = "Self-heal repair failures, by tenant: a tenant that still has no subscription after the repair step ran."
  filter      = "resource.type=\"cloud_run_revision\" AND jsonPayload.message=\"billing_self_heal_repair_failed\""

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"

    labels {
      key         = "tenant_id"
      value_type  = "STRING"
      description = "Tenant whose missing subscription self-heal could not create."
    }
  }

  label_extractors = {
    "tenant_id" = "EXTRACT(jsonPayload.tenantId)"
  }
}

resource "google_monitoring_alert_policy" "billing_missing_subscription" {
  project      = var.project_id
  display_name = "Ikaro ${var.environment} — billing missing subscription"
  combiner     = "OR"

  depends_on = [time_sleep.log_metric_propagation]

  conditions {
    display_name = "The same tenant failed repair ${var.billing_missing_subscription_failures} times in ${var.billing_reconcile_failing_window_seconds / 3600} h"

    condition_threshold {
      filter = join(" AND ", [
        "resource.type=\"cloud_run_revision\"",
        "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_missing_subscription.name}\"",
      ])
      comparison      = "COMPARISON_GT"
      threshold_value = var.billing_missing_subscription_failures - 1
      duration        = "0s"

      # One series per tenant: a log-based series also carries the Cloud Run revision, so two failures
      # for the same tenant across a deploy are two series; summing across revisions and grouping by
      # the tenant label keeps the count per tenant and not per revision.
      aggregations {
        alignment_period     = "${var.billing_reconcile_failing_window_seconds}s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["metric.label.tenant_id"]
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.email.id]
  user_labels           = var.labels

  documentation {
    content   = "A tenant has no billing subscription and self-heal could not create it (${var.billing_missing_subscription_failures} repair failures within ${var.billing_reconcile_failing_window_seconds / 3600} h, about 90 minutes after the tenant was created). Runbook: ${local.billing_runbook_links.missing_sub}"
    mime_type = "text/markdown"
  }
}

resource "google_logging_metric" "billing_suspension_freeze" {
  project     = var.project_id
  name        = "ikaro-${var.environment}-billing-suspension-freeze"
  description = "Hourly self-heal runs that found the suspension freeze on (billing_suspension_freeze with frozen true)."
  filter      = "resource.type=\"cloud_run_revision\" AND jsonPayload.message=\"billing_suspension_freeze\" AND jsonPayload.frozen=true"

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }
}

resource "google_monitoring_alert_policy" "billing_suspension_freeze" {
  project      = var.project_id
  display_name = "Ikaro ${var.environment} — billing suspension freeze active"
  combiner     = "OR"

  depends_on = [time_sleep.log_metric_propagation]

  conditions {
    display_name = "The suspension freeze is on"

    condition_threshold {
      filter = join(" AND ", [
        "resource.type=\"cloud_run_revision\"",
        "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_suspension_freeze.name}\"",
      ])
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"

      aggregations {
        alignment_period     = "3600s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.email.id]
  user_labels           = var.labels

  documentation {
    content   = "The billing suspension freeze is on: no tenant is suspended for non-payment while it lasts (no successful reconcile for 24 h, or two failed provider health reads). One successful reconcile clears it. Runbook: ${local.billing_runbook_links.freeze}"
    mime_type = "text/markdown"
  }
}

# ---------------------------------------------------------------------------
# Missing template, dispute opened
# ---------------------------------------------------------------------------

resource "google_logging_metric" "billing_template_missing" {
  project     = var.project_id
  name        = "ikaro-${var.environment}-billing-template-missing"
  description = "A Billing email could not be rendered because a platform template is absent (a log line with event billing_template_missing; the message text differs, the `event` field is the contract)."
  filter      = "resource.type=\"cloud_run_revision\" AND jsonPayload.event=\"billing_template_missing\""

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }
}

resource "google_monitoring_alert_policy" "billing_template_missing" {
  project      = var.project_id
  display_name = "Ikaro ${var.environment} — billing platform template missing"
  combiner     = "OR"

  depends_on = [time_sleep.log_metric_propagation]

  conditions {
    display_name = "A billing email template is missing at runtime"

    condition_threshold {
      filter = join(" AND ", [
        "resource.type=\"cloud_run_revision\"",
        "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_template_missing.name}\"",
      ])
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"

      aggregations {
        alignment_period     = "3600s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.email.id]
  user_labels           = var.labels

  documentation {
    content   = "A billing email could not be rendered: a platform template row or its text is missing for a locale. Billing emails are money-critical. Runbook: ${local.billing_runbook_links.missing_template}"
    mime_type = "text/markdown"
  }
}

resource "google_logging_metric" "billing_dispute_opened" {
  project     = var.project_id
  name        = "ikaro-${var.environment}-billing-dispute-opened"
  description = "A chargeback request or dispute was opened for a charge (billing_dispute_opened)."
  filter      = "resource.type=\"cloud_run_revision\" AND jsonPayload.message=\"billing_dispute_opened\""

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }
}

resource "google_monitoring_alert_policy" "billing_dispute_opened" {
  project      = var.project_id
  display_name = "Ikaro ${var.environment} — billing dispute opened"
  combiner     = "OR"

  depends_on = [time_sleep.log_metric_propagation]

  conditions {
    display_name = "A dispute was opened for a charge"

    condition_threshold {
      filter = join(" AND ", [
        "resource.type=\"cloud_run_revision\"",
        "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_dispute_opened.name}\"",
      ])
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"

      aggregations {
        alignment_period     = "3600s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.email.id]
  user_labels           = var.labels

  documentation {
    content   = "A chargeback request or dispute was opened for a charge. Access is unchanged, but the provider's evidence deadline is short: upload the evidence in the provider console. Runbook: ${local.billing_runbook_links.dispute_opened}"
    mime_type = "text/markdown"
  }
}

# ---------------------------------------------------------------------------
# Billing job did not run: one metric and one policy per job
# ---------------------------------------------------------------------------

resource "google_logging_metric" "billing_job_run" {
  for_each = local.billing_job_alerts

  project     = var.project_id
  name        = "ikaro-${var.environment}-billing-job-run-${each.key}"
  description = "The per-run line of the billing ${each.value.title} job (${each.value.message}): one per run, whatever its outcome."
  filter      = "resource.type=\"cloud_run_revision\" AND jsonPayload.message=\"${each.value.message}\""

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }
}

resource "google_monitoring_alert_policy" "billing_job_did_not_run" {
  for_each = local.billing_job_alerts

  project      = var.project_id
  display_name = "Ikaro ${var.environment} — billing job did not run: ${each.value.title}"
  combiner     = "OR"
  # A job still paused in this environment (production until M26-S39) never writes its line.
  enabled = !contains(var.billing_paused_scheduler_jobs, each.value.scheduler_job)

  depends_on = [time_sleep.log_metric_propagation]

  conditions {
    display_name = "No ${each.value.message} line in ${each.value.window / 3600} h"

    condition_threshold {
      filter = join(" AND ", [
        "resource.type=\"cloud_run_revision\"",
        "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_job_run[each.key].name}\"",
      ])
      comparison      = "COMPARISON_LT"
      threshold_value = 1
      # A series that never reported, or stopped reporting, is a violation; the setting is ignored
      # with a zero duration (Cloud Monitoring alertPolicies API).
      duration                = "60s"
      evaluation_missing_data = "EVALUATION_MISSING_DATA_ACTIVE"

      aggregations {
        alignment_period     = "${each.value.window}s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.email.id]
  user_labels           = var.labels

  documentation {
    content   = "The billing ${each.value.title} job wrote no ${each.value.message} line in ${each.value.window / 3600} h: the scheduler did not fire, the handler did not run, or it failed before logging. Scheduler job: ${each.value.scheduler_job}. Runbook: ${local.billing_runbook_links.job_did_not_run}"
    mime_type = "text/markdown"
  }
}

# ---------------------------------------------------------------------------
# Tenant purge: the operational signals (M27-S23), one metric and one policy per signal
# ---------------------------------------------------------------------------

resource "google_logging_metric" "billing_purge_signal" {
  for_each = local.billing_purge_alerts

  project     = var.project_id
  name        = "ikaro-${var.environment}-billing-purge-${replace(each.key, "_", "-")}"
  description = each.value.description
  filter      = each.value.filter

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }
}

resource "google_monitoring_alert_policy" "billing_purge_signal" {
  for_each = local.billing_purge_alerts

  project      = var.project_id
  display_name = "Ikaro ${var.environment} — billing purge ${each.value.title}"
  combiner     = "OR"
  severity     = each.value.severity
  # Always enabled, never tied to billing_paused_scheduler_jobs: these lines are written by the
  # manual delete, the discard and a retry too, which run whatever the scheduler job does.
  enabled = true

  depends_on = [time_sleep.log_metric_propagation]

  conditions {
    display_name = each.value.condition

    condition_threshold {
      filter = join(" AND ", [
        "resource.type=\"cloud_run_revision\"",
        "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_purge_signal[each.key].name}\"",
      ])
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"

      aggregations {
        alignment_period     = "3600s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.email.id]
  user_labels           = var.labels

  documentation {
    content   = "${each.value.body} Runbook: ${local.billing_runbook_links[each.value.runbook]}"
    mime_type = "text/markdown"
  }
}

# ---------------------------------------------------------------------------
# Billing dashboard: the KPI numbers (never a worklist) and the alert states
# ---------------------------------------------------------------------------

resource "google_logging_metric" "billing_charge_paid" {
  project     = var.project_id
  name        = "ikaro-${var.environment}-billing-charge-paid"
  description = "Charges that became PAID (billing_charge_paid), by source: WEBHOOK, or PROVIDER_READ when reconcile, the sweep's re-read, the on-demand refresh or a cancel applied it."
  filter      = "resource.type=\"cloud_run_revision\" AND jsonPayload.message=\"billing_charge_paid\""

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"

    labels {
      key         = "source"
      value_type  = "STRING"
      description = "WEBHOOK, or PROVIDER_READ when the webhook did not apply the payment."
    }
  }

  label_extractors = {
    "source" = "EXTRACT(jsonPayload.source)"
  }
}

resource "google_logging_metric" "billing_reactivation_lag" {
  project     = var.project_id
  name        = "ikaro-${var.environment}-billing-reactivation-lag"
  description = "Time from the provider's payment instant to the payment being applied, for payments that lifted a suspension (billing_charge_paid with reactivated true), in ms."
  filter      = "resource.type=\"cloud_run_revision\" AND jsonPayload.message=\"billing_charge_paid\" AND jsonPayload.reactivated=true"

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "DISTRIBUTION"
    unit        = "ms"
  }

  value_extractor = "EXTRACT(jsonPayload.lagMs)"

  bucket_options {
    exponential_buckets {
      num_finite_buckets = 32
      growth_factor      = 2
      scale              = 1000
    }
  }
}

locals {
  billing_charge_paid_metric = "${local.billing_metric_type_prefix}/${google_logging_metric.billing_charge_paid.name}"

  # Every billing alert policy the dashboard's incident list follows, as the resources name them
  # (`projects/{project}/alertPolicies/{id}`); the widget trims the project prefix.
  billing_policy_resource_names = concat(
    [
      google_monitoring_alert_policy.billing_webhook_failure.name,
      google_monitoring_alert_policy.billing_reconcile_failing.name,
      google_monitoring_alert_policy.billing_reconcile_truncated.name,
      google_monitoring_alert_policy.billing_reconcile_drift_warning.name,
      google_monitoring_alert_policy.billing_reconcile_drift_critical.name,
      google_monitoring_alert_policy.billing_charge_creation_stuck.name,
      google_monitoring_alert_policy.billing_missing_subscription.name,
      google_monitoring_alert_policy.billing_suspension_freeze.name,
      google_monitoring_alert_policy.billing_template_missing.name,
      google_monitoring_alert_policy.billing_dispute_opened.name,
    ],
    [for policy in google_monitoring_alert_policy.billing_job_did_not_run : policy.name],
    [for policy in google_monitoring_alert_policy.billing_purge_signal : policy.name],
  )

  billing_dashboard_widgets = [
    {
      # The KPI "paid with no manual action": a high value is drift (the webhook should have applied
      # the payment). A weekly share over the whole week, not a daily count.
      title = "Share of charges paid by a provider read, weekly (drift indicator)"
      xyChart = {
        dataSets = [
          {
            timeSeriesQuery = {
              timeSeriesFilterRatio = {
                numerator = {
                  filter = "metric.type=\"${local.billing_charge_paid_metric}\" AND metric.label.source=\"PROVIDER_READ\""
                  aggregation = {
                    alignmentPeriod    = "604800s"
                    perSeriesAligner   = "ALIGN_SUM"
                    crossSeriesReducer = "REDUCE_SUM"
                  }
                }
                denominator = {
                  filter = "metric.type=\"${local.billing_charge_paid_metric}\""
                  aggregation = {
                    alignmentPeriod    = "604800s"
                    perSeriesAligner   = "ALIGN_SUM"
                    crossSeriesReducer = "REDUCE_SUM"
                  }
                }
              }
            }
            plotType = "LINE"
          }
        ]
      }
    },
    {
      title = "Charges paid, by source (WEBHOOK vs PROVIDER_READ)"
      xyChart = {
        dataSets = [
          {
            timeSeriesQuery = {
              timeSeriesFilter = {
                filter = "metric.type=\"${local.billing_charge_paid_metric}\""
                aggregation = {
                  alignmentPeriod    = "86400s"
                  perSeriesAligner   = "ALIGN_SUM"
                  crossSeriesReducer = "REDUCE_SUM"
                  groupByFields      = ["metric.label.source"]
                }
              }
            }
            plotType = "STACKED_BAR"
          }
        ]
      }
    },
    {
      title = "Payment to reactivation time, p95 (ms)"
      xyChart = {
        dataSets = [
          {
            timeSeriesQuery = {
              timeSeriesFilter = {
                filter = "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_reactivation_lag.name}\""
                # A log-based series carries the Cloud Run revision, so a percentile per series is
                # one line per revision on a deploy day. ALIGN_DELTA keeps each series a distribution
                # and REDUCE_PERCENTILE_95 combines them across revisions: the platform-wide p95.
                aggregation = {
                  alignmentPeriod    = "86400s"
                  perSeriesAligner   = "ALIGN_DELTA"
                  crossSeriesReducer = "REDUCE_PERCENTILE_95"
                }
              }
            }
            plotType = "LINE"
          }
        ]
      }
    },
    {
      # An exact count, not a percentile of a per-run distribution: a percentile is estimated from
      # bucket bounds, so a quiet day (zero corrections) would chart as a fraction.
      title = "Charges the daily reconcile pass found differing from the provider, per day"
      xyChart = {
        dataSets = [
          {
            timeSeriesQuery = {
              timeSeriesFilter = {
                filter = "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_reconcile_drift.name}\""
                aggregation = {
                  alignmentPeriod    = "86400s"
                  perSeriesAligner   = "ALIGN_SUM"
                  crossSeriesReducer = "REDUCE_SUM"
                }
              }
            }
            plotType = "STACKED_BAR"
          }
        ]
      }
    },
    {
      title = "Webhook deliveries answered 2xx vs failed"
      xyChart = {
        dataSets = [
          {
            timeSeriesQuery = {
              timeSeriesFilter = {
                filter = "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_webhook_ok.name}\""
                aggregation = {
                  alignmentPeriod    = "3600s"
                  perSeriesAligner   = "ALIGN_SUM"
                  crossSeriesReducer = "REDUCE_SUM"
                }
              }
            }
            plotType = "STACKED_BAR"
          },
          {
            timeSeriesQuery = {
              timeSeriesFilter = {
                filter = "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_webhook_failure.name}\""
                aggregation = {
                  alignmentPeriod    = "3600s"
                  perSeriesAligner   = "ALIGN_SUM"
                  crossSeriesReducer = "REDUCE_SUM"
                }
              }
            }
            plotType = "STACKED_BAR"
          }
        ]
      }
    },
    {
      # The daily KPI values (active subscriptions, involuntary churn, webhook p95, open exceptions,
      # operator interventions per 100 tenants) are rolling figures the use case computed, so the
      # panel shows the line itself: a log-based distribution metric could only chart a bucket
      # estimate of a single daily value, never the value.
      title = "Daily billing KPIs (the billing_kpi_daily lines)"
      logsPanel = {
        filter        = "resource.type=\"cloud_run_revision\" AND jsonPayload.message=\"billing_kpi_daily\""
        resourceNames = ["projects/${var.project_id}"]
      }
    },
    {
      title = "Tenant purge runs, per day"
      xyChart = {
        dataSets = [
          {
            timeSeriesQuery = {
              timeSeriesFilter = {
                filter = "metric.type=\"${local.billing_metric_type_prefix}/${google_logging_metric.billing_job_run["purge"].name}\""
                aggregation = {
                  alignmentPeriod    = "86400s"
                  perSeriesAligner   = "ALIGN_SUM"
                  crossSeriesReducer = "REDUCE_SUM"
                }
              }
            }
            plotType = "STACKED_BAR"
          }
        ]
      }
    },
    {
      title = "Tenant purge signals, per day (failed, provider incomplete, payment during a purge, warning failed)"
      xyChart = {
        dataSets = [
          for key, metric in google_logging_metric.billing_purge_signal : {
            timeSeriesQuery = {
              timeSeriesFilter = {
                filter = "metric.type=\"${local.billing_metric_type_prefix}/${metric.name}\""
                aggregation = {
                  alignmentPeriod    = "86400s"
                  perSeriesAligner   = "ALIGN_SUM"
                  crossSeriesReducer = "REDUCE_SUM"
                }
              }
            }
            plotType = "STACKED_BAR"
          }
        ]
      }
    },
    {
      title = "Tenant purge DLQ depth (undelivered messages)"
      xyChart = {
        dataSets = [
          {
            timeSeriesQuery = {
              timeSeriesFilter = {
                filter = "resource.type=\"pubsub_subscription\" AND resource.label.subscription_id=monitoring.regex.full_match(\"${local.billing_purge_dlq_pattern}\") AND metric.type=\"pubsub.googleapis.com/subscription/num_undelivered_messages\""
                aggregation = {
                  alignmentPeriod  = "60s"
                  perSeriesAligner = "ALIGN_MAX"
                }
              }
            }
            plotType = "LINE"
          }
        ]
      }
    },
    {
      title = "Billing alerts (open incidents)"
      incidentList = {
        # The dashboard API takes `alertPolicies/{id}`; a policy's own `name` is the full
        # `projects/{project}/alertPolicies/{id}`, which the first staging apply answered with a 400.
        policyNames = [
          for name in local.billing_policy_resource_names :
          trimprefix(name, "projects/${var.project_id}/")
        ]
      }
    },
  ]
}

resource "google_monitoring_dashboard" "billing" {
  project = var.project_id
  dashboard_json = jsonencode({
    displayName = "Ikaro ${var.environment} — Billing"
    gridLayout = {
      columns = "2"
      widgets = local.billing_dashboard_widgets
    }
  })
}
