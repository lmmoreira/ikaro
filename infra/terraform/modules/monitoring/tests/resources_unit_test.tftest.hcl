# Guards the resource contract variables_unit_test can't see: every alert
# policy notifies the shared channel (never a different/missing one), the
# DLQ alert's regex actually matches S19/modules/pubsub's real DLQ-inspect
# naming convention, and the SQL alerts filter the exact instance passed in
# — a future edit that broke any of these would still produce a valid plan.

mock_provider "google" {}

variables {
  project_id         = "ikaro-test"
  environment        = "staging"
  notification_email = "ops@example.com"

  cloud_run_services = {
    backend = { service_name = "ikaro-backend", max_instance_count = 3 }
    bff     = { service_name = "ikaro-bff", max_instance_count = 20 }
    web     = { service_name = "ikaro-web", max_instance_count = 20 }
  }

  uptime_checks = {
    bff = { host = "ikaro-bff-abc123-rj.a.run.app", path = "/v1/health/ready", use_ssl = true }
  }

  database_instance_name = "ikaro-staging-main"
}

run "notification_channel_uses_the_configured_email" {
  command = plan

  assert {
    condition     = google_monitoring_notification_channel.email.labels["email_address"] == var.notification_email
    error_message = "The notification channel must use var.notification_email, not a hardcoded address."
  }
}

run "every_alert_policy_declares_exactly_one_notification_channel" {
  # plan, not apply (infra/terraform/README.md: "command = plan + mock_provider
  # only ... there are no apply-mode tests in this repo" — cross-tool review
  # finding, 2026-08-08, corrected from an earlier apply-mode version).
  # google_monitoring_notification_channel.email.id is unknown at plan time,
  # so this can't assert *which* channel each policy references — only that
  # each declares exactly one, catching a policy silently shipped with zero
  # or multiple channels. Includes the SQL policies, missing from an earlier
  # version of this test (cross-tool review finding).
  command = plan

  assert {
    condition = alltrue(concat(
      [for p in google_monitoring_alert_policy.uptime_failure : length(p.notification_channels) == 1],
      [for p in google_monitoring_alert_policy.error_rate_5xx : length(p.notification_channels) == 1],
      [for p in google_monitoring_alert_policy.p99_latency : length(p.notification_channels) == 1],
      [for p in google_monitoring_alert_policy.instance_count_stuck_at_max : length(p.notification_channels) == 1],
      [for p in google_monitoring_alert_policy.sql_disk : length(p.notification_channels) == 1],
      [for p in google_monitoring_alert_policy.sql_cpu : length(p.notification_channels) == 1],
      [length(google_monitoring_alert_policy.dlq_undelivered.notification_channels) == 1],
      [length(google_monitoring_alert_policy.error_burst.notification_channels) == 1],
      [length(google_monitoring_alert_policy.outbox_backlog.notification_channels) == 1],
      [length(google_monitoring_alert_policy.collector_export_failure.notification_channels) == 1],
    ))
    error_message = "Every alert policy must declare exactly one notification channel — a policy silently shipped with zero would fail alone, undetected by any other check."
  }
}

run "dlq_alert_filter_matches_the_real_dlq_inspect_naming_convention" {
  command = plan

  assert {
    condition = strcontains(
      google_monitoring_alert_policy.dlq_undelivered.conditions[0].condition_threshold[0].filter,
      "ikaro-.*-dlq-inspect"
    )
    error_message = "The DLQ alert's filter must use the default regex matching modules/pubsub's real 'ikaro-<event>-<consumer>-dlq-inspect' subscription naming (S19) — not a different or narrower pattern that would silently miss real DLQs."
  }
}

run "dlq_alert_filter_is_gt_zero_undelivered_messages" {
  command = plan

  assert {
    condition = (
      google_monitoring_alert_policy.dlq_undelivered.conditions[0].condition_threshold[0].comparison == "COMPARISON_GT" &&
      google_monitoring_alert_policy.dlq_undelivered.conditions[0].condition_threshold[0].threshold_value == 0
    )
    error_message = "DLQ handling contract (M17 plan §S19): alert on ANY undelivered message (> 0), not a nonzero tolerance — DLQs are alert-only and never auto-consumed, so even one message needs a human to look."
  }
}

run "sql_alert_filters_reference_the_exact_configured_instance" {
  command = plan

  assert {
    condition = strcontains(
      google_monitoring_alert_policy.sql_disk[0].conditions[0].condition_threshold[0].filter,
      "${var.project_id}:${var.database_instance_name}"
    )
    error_message = "The SQL disk alert must filter on this exact project:instance pair, not a wildcard that could match a different env's instance."
  }
}

run "business_counter_metrics_filter_on_their_exact_log_message" {
  command = plan

  assert {
    condition = alltrue([
      strcontains(google_logging_metric.booking_requested.filter, "\"Booking requested\""),
      strcontains(google_logging_metric.booking_approved.filter, "\"Booking approved\""),
      strcontains(google_logging_metric.booking_completed.filter, "\"Booking completed\""),
      strcontains(google_logging_metric.notification_failed.filter, "\"Notification failed\""),
      strcontains(google_logging_metric.customer_logins.filter, "\"Customer login\""),
      strcontains(google_logging_metric.staff_logins.filter, "\"Staff login\""),
    ])
    error_message = "Each M17-S54 log-based metric must filter on its own exact log message — a drifted filter would silently stop counting the real log line."
  }
}

run "business_counter_metrics_extract_tenant_id" {
  command = plan

  assert {
    condition = alltrue([
      google_logging_metric.booking_requested.label_extractors["tenant_id"] == "EXTRACT(jsonPayload.tenantId)",
      google_logging_metric.booking_approved.label_extractors["tenant_id"] == "EXTRACT(jsonPayload.tenantId)",
      google_logging_metric.booking_completed.label_extractors["tenant_id"] == "EXTRACT(jsonPayload.tenantId)",
      google_logging_metric.notification_failed.label_extractors["tenant_id"] == "EXTRACT(jsonPayload.tenantId)",
      google_logging_metric.customer_logins.label_extractors["tenant_id"] == "EXTRACT(jsonPayload.tenantId)",
      google_logging_metric.staff_logins.label_extractors["tenant_id"] == "EXTRACT(jsonPayload.tenantId)",
    ])
    error_message = "Every M17-S54 business counter must extract tenant_id from jsonPayload.tenantId — the 'by tenant' breakdown the story asks for depends on this label existing."
  }
}

run "outbox_backlog_threshold_is_three_sweep_intervals" {
  command = plan

  variables {
    outbox_sweep_interval_seconds = 300
  }

  assert {
    condition     = google_monitoring_alert_policy.outbox_backlog.conditions[0].condition_threshold[0].threshold_value == 900
    error_message = "The outbox-backlog alert threshold must be exactly 3x the sweep interval (TD24-S05 cross-reference), not a separately hardcoded number that could drift from the actual schedule."
  }
}

run "log_metric_propagation_sleep_is_wired_correctly" {
  # Guards the cross-tool review fix (2026-08-08): create_duration must
  # match GCP's own documented worst-case propagation window, and triggers
  # must reference all 3 log-based metrics' ids so a future metric change
  # (e.g. M17-S54) forces the sleep to re-run rather than being silently
  # skipped because time_sleep already exists in state.
  command = plan

  assert {
    condition     = time_sleep.log_metric_propagation.create_duration == "600s"
    error_message = "create_duration must be 600s (10 min) — Google's own troubleshooting docs for this exact error state 'at least ten minutes', not an unverified shorter empirical guess."
  }

  assert {
    condition = alltrue([
      contains(keys(time_sleep.log_metric_propagation.triggers), "error_count_id"),
      contains(keys(time_sleep.log_metric_propagation.triggers), "outbox_backlog_age_id"),
      contains(keys(time_sleep.log_metric_propagation.triggers), "collector_export_failure_id"),
    ])
    error_message = "triggers must reference every log-based metric with an alert policy consuming it — depends_on alone only orders the sleep's first create, it does not force a re-wait when a metric is later changed/recreated. M17-S54's 6 new business counters have no alert policy, so none need a trigger entry."
  }
}

run "engineering_dashboard_contains_a_widget_per_service_plus_shared_tiles" {
  # Cardinality (exactly one dashboard per module instantiation) is a
  # syntactic property of the resource having no count/for_each — no
  # assertion can regress it, so this instead guards the real risk: a
  # broken `for` expression in one of the widget locals silently producing
  # an empty or truncated array while the plan still succeeds (cross-tool
  # review finding, 2026-08-08). Split into engineering/business dashboards
  # in M17-S56 — this run covers the Engineering side only.
  command = plan

  assert {
    condition = (
      length(jsondecode(google_monitoring_dashboard.engineering.dashboard_json).gridLayout.widgets)
      == (3 * length(var.cloud_run_services)) + 3 + 1
    )
    error_message = "Expected 3 tiles per Cloud Run service (request rate, latency, instance count) plus 1 SQL tile (database_instance_name is set in this fixture) plus 2 Pub/Sub tiles plus 1 M17-S55 GMP booking-creation-latency tile — a broken widget local would still produce a valid but empty/truncated plan."
  }
}

run "business_dashboard_contains_exactly_the_six_business_counter_tiles" {
  # M17-S56: business_counter_widgets moved to its own dashboard, alongside
  # the tenant_id dashboardFilters pinned filter below.
  command = plan

  assert {
    condition = (
      length(jsondecode(google_monitoring_dashboard.business.dashboard_json).gridLayout.widgets)
      == 6
    )
    error_message = "Expected exactly 6 M17-S54 business-counter tiles (booking requested/approved/completed, notification failed, customer logins, staff logins) on the Business dashboard — a broken widget local would still produce a valid but empty/truncated plan."
  }
}

run "business_counter_widgets_are_aggregated_not_grouped_by_tenant" {
  # Cross-tool review finding (Codex, PR #359, 2026-08-12): a per-tenant
  # STACKED_BAR breakdown (groupByFields on tenant_id) silently truncates
  # past Cloud Monitoring's ~50-series-per-chart cap as active tenant count
  # grows — exactly this platform's intended trajectory. Widgets aggregate
  # instead; tenant_id stays a metric label the M17-S56 dashboardFilters
  # pinned filter (and Cloud Logging) can drill into, just not a
  # dashboard-chart dimension.
  command = plan

  assert {
    # No `if strcontains(w.title, "(total)")` guard (removed, cross-tool
    # review finding, CodeRabbit, 2026-08-13): the Business dashboard now
    # contains only these 6 counter widgets, so the title filter was
    # vestigial and would have silently skipped validating any widget whose
    # title changed — validate every widget on this dashboard instead.
    condition = alltrue([
      for w in jsondecode(google_monitoring_dashboard.business.dashboard_json).gridLayout.widgets :
      (
        w.xyChart.dataSets[0].timeSeriesQuery.timeSeriesFilter.aggregation.crossSeriesReducer == "REDUCE_SUM" &&
        !contains(keys(w.xyChart.dataSets[0].timeSeriesQuery.timeSeriesFilter.aggregation), "groupByFields")
      )
    ])
    error_message = "Every M17-S54 business-counter widget must be REDUCE_SUM-aggregated with no groupByFields — a per-tenant breakdown here would silently truncate past Cloud Monitoring's ~50-series-per-chart cap as tenant count grows."
  }
}

run "business_dashboard_has_the_tenant_id_pinned_filter" {
  # M17-S56: the per-tenant drill-down. Confirmed against Google's
  # DashboardFilter API reference (com.google.monitoring.dashboard.v1.
  # DashboardFilter) — labelKey is the bare label name (not
  # "metric.label.tenant_id"), and templateVariable/stringValue must stay
  # unset: omitting templateVariable makes this a pinned filter that
  # auto-applies to every widget carrying the label (no per-widget query
  # wiring needed); omitting stringValue keeps the default view unfiltered,
  # matching M17-S54's shipped aggregate-totals default. This only proves
  # the JSON is well-formed and shaped as intended — like every other
  # query/filter string in this module, the Cloud Monitoring API validates
  # it server-side only; live-verify in staging before trusting it renders
  # a working filter control.
  command = plan

  assert {
    condition = (
      jsondecode(google_monitoring_dashboard.business.dashboard_json).dashboardFilters ==
      [
        {
          labelKey   = "tenant_id"
          filterType = "METRIC_LABEL"
        }
      ]
    )
    error_message = "Business dashboard must have exactly one dashboardFilters entry: labelKey=tenant_id, filterType=METRIC_LABEL, no templateVariable/stringValue (pinned filter, unfiltered by default)."
  }
}

run "engineering_dashboard_has_no_dashboard_filters" {
  # The tenant_id filter must not leak onto the Engineering dashboard — none
  # of its widgets carry a tenant_id label, so a filter there would be dead
  # UI at best and misleading at worst.
  command = plan

  assert {
    condition     = !contains(keys(jsondecode(google_monitoring_dashboard.engineering.dashboard_json)), "dashboardFilters")
    error_message = "Engineering dashboard must not declare dashboardFilters — its widgets carry no tenant_id label, so a tenant filter there would be dead/misleading UI."
  }
}

# ---------------------------------------------------------------------------
# M26-S36: the billing alerts, their runbook links and the Billing dashboard
# ---------------------------------------------------------------------------

run "every_billing_alert_notifies_the_shared_channel_and_links_its_own_runbook" {
  # An alert body must name its runbook with an exact link (the `####` heading of
  # docs/RUNBOOKS.md), and every policy must notify the one shared channel.
  command = plan

  assert {
    condition = alltrue([
      for policy in [
        google_monitoring_alert_policy.billing_webhook_failure,
        google_monitoring_alert_policy.billing_reconcile_failing,
        google_monitoring_alert_policy.billing_reconcile_truncated,
        google_monitoring_alert_policy.billing_reconcile_drift_warning,
        google_monitoring_alert_policy.billing_reconcile_drift_critical,
        google_monitoring_alert_policy.billing_charge_creation_stuck,
        google_monitoring_alert_policy.billing_missing_subscription,
        google_monitoring_alert_policy.billing_suspension_freeze,
        google_monitoring_alert_policy.billing_template_missing,
        google_monitoring_alert_policy.billing_dispute_opened,
      ] : length(policy.notification_channels) == 1
    ])
    error_message = "Every billing alert policy must declare exactly one notification channel."
  }

  assert {
    condition = alltrue([
      for policy in google_monitoring_alert_policy.billing_job_did_not_run : length(policy.notification_channels) == 1
    ])
    error_message = "Every billing job-did-not-run policy must declare exactly one notification channel."
  }

  assert {
    condition = alltrue([
      for policy in google_monitoring_alert_policy.billing_purge_signal : length(policy.notification_channels) == 1
    ])
    error_message = "Every billing purge-signal policy must declare exactly one notification channel."
  }

  assert {
    condition = alltrue([
      strcontains(google_monitoring_alert_policy.billing_webhook_failure.documentation[0].content, "${var.runbook_base_url}#webhook"),
      strcontains(google_monitoring_alert_policy.billing_reconcile_failing.documentation[0].content, "${var.runbook_base_url}#reconcile-failing"),
      strcontains(google_monitoring_alert_policy.billing_reconcile_truncated.documentation[0].content, "${var.runbook_base_url}#reconcile-truncated"),
      strcontains(google_monitoring_alert_policy.billing_reconcile_drift_warning.documentation[0].content, "${var.runbook_base_url}#drift"),
      strcontains(google_monitoring_alert_policy.billing_reconcile_drift_critical.documentation[0].content, "${var.runbook_base_url}#drift"),
      strcontains(google_monitoring_alert_policy.billing_charge_creation_stuck.documentation[0].content, "${var.runbook_base_url}#charge-creation"),
      strcontains(google_monitoring_alert_policy.billing_missing_subscription.documentation[0].content, "${var.runbook_base_url}#provisioned-but-no-subscription"),
      strcontains(google_monitoring_alert_policy.billing_suspension_freeze.documentation[0].content, "${var.runbook_base_url}#suspension-freeze-active"),
      strcontains(google_monitoring_alert_policy.billing_template_missing.documentation[0].content, "${var.runbook_base_url}#billing-email-not-received"),
      strcontains(google_monitoring_alert_policy.billing_dispute_opened.documentation[0].content, "${var.runbook_base_url}#dispute-opened"),
    ])
    error_message = "Each billing alert body must carry the exact link to its own `####` runbook heading in docs/RUNBOOKS.md, not a link to the section."
  }

  assert {
    condition = alltrue([
      for policy in google_monitoring_alert_policy.billing_job_did_not_run :
      strcontains(policy.documentation[0].content, "${var.runbook_base_url}#billing-job-did-not-run")
    ])
    error_message = "Each billing-job-did-not-run body must link the 'Billing job did not run' runbook entry."
  }

  assert {
    condition = alltrue([
      strcontains(google_monitoring_alert_policy.billing_purge_signal["job_failed"].documentation[0].content, "${var.runbook_base_url}#purge-job-failed-or-stalled"),
      strcontains(google_monitoring_alert_policy.billing_purge_signal["provider_incomplete"].documentation[0].content, "${var.runbook_base_url}#purge-provider-incomplete"),
      strcontains(google_monitoring_alert_policy.billing_purge_signal["payment_during_purge"].documentation[0].content, "${var.runbook_base_url}#payment-during-a-purge"),
      strcontains(google_monitoring_alert_policy.billing_purge_signal["warning_failed"].documentation[0].content, "${var.runbook_base_url}#purge-warning-email-failed"),
    ])
    error_message = "Each purge-signal body must carry the exact link to its own `####` runbook heading in docs/RUNBOOKS.md (M27-S23)."
  }
}

run "webhook_metrics_read_the_web_request_log_and_exclude_a_401" {
  # The provider calls the web gateway and the BFF logs nothing per request, so the signal is the
  # ikaro-web Cloud Run request log. A 401 (wrong or rotated token, a scanner) must never count.
  command = plan

  assert {
    condition = alltrue([
      strcontains(google_logging_metric.billing_webhook_failure.filter, "resource.labels.service_name=\"ikaro-web\""),
      strcontains(google_logging_metric.billing_webhook_failure.filter, "run.googleapis.com%2Frequests"),
      strcontains(google_logging_metric.billing_webhook_failure.filter, "/v1/public/billing/webhooks/asaas"),
      strcontains(google_logging_metric.billing_webhook_failure.filter, "httpRequest.status>=300"),
    ])
    error_message = "The webhook failure metric must read the ikaro-web request log for the provider's route and count non-2xx statuses."
  }

  assert {
    condition     = strcontains(google_logging_metric.billing_webhook_failure.filter, "httpRequest.status!=401")
    error_message = "The webhook failure metric must exclude a 401: a token rotation produces a burst of them by design and it is not a processing failure."
  }

  assert {
    condition     = strcontains(google_logging_metric.billing_webhook_5xx.filter, "httpRequest.status>=500") && !strcontains(google_logging_metric.billing_webhook_5xx.filter, "401")
    error_message = "The 5xx metric counts statuses of 500 and above only."
  }
}

run "webhook_failure_policy_has_the_count_the_5xx_and_the_paused_queue_legs" {
  command = plan

  assert {
    condition = (
      length(google_monitoring_alert_policy.billing_webhook_failure.conditions) == 3 &&
      google_monitoring_alert_policy.billing_webhook_failure.combiner == "OR" &&
      google_monitoring_alert_policy.billing_webhook_failure.conditions[0].condition_threshold[0].comparison == "COMPARISON_GT" &&
      google_monitoring_alert_policy.billing_webhook_failure.conditions[0].condition_threshold[0].threshold_value == 2 &&
      google_monitoring_alert_policy.billing_webhook_failure.conditions[0].condition_threshold[0].aggregations[0].alignment_period == "900s" &&
      google_monitoring_alert_policy.billing_webhook_failure.conditions[1].condition_threshold[0].threshold_value == 0 &&
      google_monitoring_alert_policy.billing_webhook_failure.conditions[2].condition_threshold[0].threshold_value == 0
    )
    error_message = "The webhook alert must OR three legs: more than 2 failures (3 or more) in 15 min, any 5xx (more than 0), and the paused provider queue (more than 0)."
  }

  assert {
    condition     = strcontains(google_logging_metric.billing_webhook_queue_paused.filter, "jsonPayload.webhookAlert=\"RAISED\"")
    error_message = "The paused-queue leg reads billing_provider_health with webhookAlert RAISED."
  }
}

run "reconcile_failing_reads_a_success_predicate_that_includes_every_failure" {
  # A provider account whose pass cannot be recorded fails the run without touching `failed` or
  # `selectionFailed`, so the success metric must read `failures = 0`, and the policy must treat a
  # series that stopped reporting as a violation (evaluation_missing_data ACTIVE, which needs a
  # non-zero duration).
  command = plan

  assert {
    condition     = strcontains(google_logging_metric.billing_reconcile_success.filter, "jsonPayload.failures=0")
    error_message = "The reconcile success metric must count runs whose `failures` field is 0."
  }

  assert {
    condition = (
      google_monitoring_alert_policy.billing_reconcile_failing.conditions[0].condition_threshold[0].comparison == "COMPARISON_LT" &&
      google_monitoring_alert_policy.billing_reconcile_failing.conditions[0].condition_threshold[0].threshold_value == 1 &&
      google_monitoring_alert_policy.billing_reconcile_failing.conditions[0].condition_threshold[0].evaluation_missing_data == "EVALUATION_MISSING_DATA_ACTIVE" &&
      google_monitoring_alert_policy.billing_reconcile_failing.conditions[0].condition_threshold[0].duration == "60s" &&
      google_monitoring_alert_policy.billing_reconcile_failing.conditions[0].condition_threshold[0].aggregations[0].alignment_period == "10800s"
    )
    error_message = "Reconcile failing must fire on fewer than 1 successful run in 3 h, with missing data counted as a violation and a duration of at least 60 s (the setting is ignored with a zero duration)."
  }

  assert {
    condition     = google_monitoring_alert_policy.billing_reconcile_failing.enabled
    error_message = "With no paused jobs (staging), the reconcile-failing alert must be enabled."
  }
}

run "paused_jobs_disable_their_own_did_not_run_alert_and_the_reconcile_failing_alert" {
  # Production creates every billing job paused until M26-S39: a job paused on purpose never
  # writes its per-run line, so its alert must not page. Enabling the job is one edit in the env
  # root, which also enables its alert.
  command = plan

  variables {
    billing_paused_scheduler_jobs = ["ikaro-cron-billing-issue-charges", "ikaro-cron-billing-reconcile"]
  }

  assert {
    condition = (
      !google_monitoring_alert_policy.billing_job_did_not_run["issue"].enabled &&
      !google_monitoring_alert_policy.billing_job_did_not_run["reconcile"].enabled &&
      google_monitoring_alert_policy.billing_job_did_not_run["sweep"].enabled &&
      google_monitoring_alert_policy.billing_job_did_not_run["reminders"].enabled
    )
    error_message = "Only the alerts of the jobs in billing_paused_scheduler_jobs may be disabled."
  }

  assert {
    condition     = !google_monitoring_alert_policy.billing_reconcile_failing.enabled
    error_message = "The reconcile-failing alert must be disabled while the reconcile job is paused."
  }
}

run "the_purge_did_not_run_alert_is_disabled_while_paused_and_the_operational_purge_alerts_are_not" {
  # A job in the paused list never writes its run line (the tenant purge sweep is not listed today, M27-S23,
  # but the module supports it): its missed-run alert must not page, but the manual delete, the discard and a retry write the failure, provider
  # and payment lines whatever the cron does, so those four alerts stay on.
  command = plan

  variables {
    billing_paused_scheduler_jobs = ["ikaro-cron-billing-tenant-purge"]
  }

  assert {
    condition = (
      !google_monitoring_alert_policy.billing_job_did_not_run["purge"].enabled &&
      google_monitoring_alert_policy.billing_job_did_not_run["issue"].enabled &&
      google_monitoring_alert_policy.billing_job_did_not_run["sweep"].enabled
    )
    error_message = "Pausing the tenant purge job must disable only its own did-not-run alert."
  }

  assert {
    condition = alltrue([
      for policy in google_monitoring_alert_policy.billing_purge_signal : policy.enabled
    ])
    error_message = "The operational purge alerts (failed, provider incomplete, payment during a purge, warning failed) must stay enabled while the sweep's scheduler job is paused."
  }
}

run "the_purge_did_not_run_alert_is_enabled_when_the_job_is_not_paused" {
  command = plan

  assert {
    condition     = google_monitoring_alert_policy.billing_job_did_not_run["purge"].enabled
    error_message = "With the tenant purge job out of the paused list, its did-not-run alert must be enabled."
  }
}

run "job_did_not_run_windows_are_two_hours_for_hourly_jobs_and_25_hours_for_daily_ones" {
  # Cloud Monitoring caps an alerting policy's alignment period at 25 hours (90000 s), so the
  # daily jobs get 25 h and not the 26 h first written.
  command = plan

  assert {
    condition = (
      google_monitoring_alert_policy.billing_job_did_not_run["sweep"].conditions[0].condition_threshold[0].aggregations[0].alignment_period == "7200s" &&
      google_monitoring_alert_policy.billing_job_did_not_run["reconcile"].conditions[0].condition_threshold[0].aggregations[0].alignment_period == "7200s" &&
      google_monitoring_alert_policy.billing_job_did_not_run["issue"].conditions[0].condition_threshold[0].aggregations[0].alignment_period == "90000s" &&
      google_monitoring_alert_policy.billing_job_did_not_run["reminders"].conditions[0].condition_threshold[0].aggregations[0].alignment_period == "90000s" &&
      google_monitoring_alert_policy.billing_job_did_not_run["purge"].conditions[0].condition_threshold[0].aggregations[0].alignment_period == "90000s"
    )
    error_message = "Hourly jobs (sweep, reconcile) get a 2 h window and daily jobs (issue, reminders, purge) a 25 h window."
  }

  assert {
    condition = alltrue([
      for policy in google_monitoring_alert_policy.billing_job_did_not_run : (
        policy.conditions[0].condition_threshold[0].comparison == "COMPARISON_LT" &&
        policy.conditions[0].condition_threshold[0].threshold_value == 1 &&
        policy.conditions[0].condition_threshold[0].evaluation_missing_data == "EVALUATION_MISSING_DATA_ACTIVE" &&
        policy.conditions[0].condition_threshold[0].duration == "60s"
      )
    ])
    error_message = "Every job-did-not-run policy must fire on fewer than 1 run line, count a series that never reported or stopped as a violation, and use a duration of at least 60 s."
  }

  assert {
    condition = alltrue([
      strcontains(google_logging_metric.billing_job_run["issue"].filter, "billing_issue_charges_run"),
      strcontains(google_logging_metric.billing_job_run["sweep"].filter, "billing_status_sweep_run"),
      strcontains(google_logging_metric.billing_job_run["reminders"].filter, "billing_reminders_run"),
      strcontains(google_logging_metric.billing_job_run["reconcile"].filter, "billing_reconcile_run"),
      strcontains(google_logging_metric.billing_job_run["purge"].filter, "billing_tenant_purge_run"),
    ])
    error_message = "Each job's metric must read exactly that job's per-run line."
  }
}

run "missing_subscription_counts_per_tenant_not_across_tenants" {
  command = plan

  assert {
    condition     = google_logging_metric.billing_missing_subscription.label_extractors["tenant_id"] == "EXTRACT(jsonPayload.tenantId)"
    error_message = "The missing-subscription metric must carry the tenant id as a label."
  }

  assert {
    condition = (
      google_monitoring_alert_policy.billing_missing_subscription.conditions[0].condition_threshold[0].aggregations[0].cross_series_reducer == "REDUCE_SUM" &&
      length(google_monitoring_alert_policy.billing_missing_subscription.conditions[0].condition_threshold[0].aggregations[0].group_by_fields) == 1 &&
      contains(google_monitoring_alert_policy.billing_missing_subscription.conditions[0].condition_threshold[0].aggregations[0].group_by_fields, "metric.label.tenant_id") &&
      google_monitoring_alert_policy.billing_missing_subscription.conditions[0].condition_threshold[0].comparison == "COMPARISON_GT" &&
      google_monitoring_alert_policy.billing_missing_subscription.conditions[0].condition_threshold[0].threshold_value == 1
    )
    error_message = "The count must be per tenant and not per Cloud Run revision: summed across revisions and grouped by the tenant label, two repair failures (more than 1) for the same tenant, not two across the platform."
  }
}

run "template_missing_reads_the_event_field_not_the_message" {
  # The line is logged with the message 'Billing platform template missing' and the fixed field
  # `event: billing_template_missing`: the field is the contract.
  command = plan

  assert {
    condition     = strcontains(google_logging_metric.billing_template_missing.filter, "jsonPayload.event=\"billing_template_missing\"") && !strcontains(google_logging_metric.billing_template_missing.filter, "jsonPayload.message")
    error_message = "The missing-template metric must filter on jsonPayload.event, not on the message."
  }
}

run "creation_stuck_filters_on_the_attempt_number_and_follows_the_variable" {
  command = plan

  assert {
    condition     = strcontains(google_logging_metric.billing_charge_creation_stuck.filter, "jsonPayload.attempts>=3")
    error_message = "By default the stuck alert fires from the third failed attempt."
  }
}

run "creation_stuck_attempts_follows_a_non_default_value" {
  command = plan

  variables {
    billing_creation_stuck_attempts = 5
  }

  assert {
    condition     = strcontains(google_logging_metric.billing_charge_creation_stuck.filter, "jsonPayload.attempts>=5")
    error_message = "The attempts threshold must come from billing_creation_stuck_attempts, not a hardcoded 3."
  }
}

run "drift_has_a_warning_for_any_difference_and_a_critical_above_the_threshold" {
  command = plan

  assert {
    condition = (
      google_monitoring_alert_policy.billing_reconcile_drift_warning.severity == "WARNING" &&
      google_monitoring_alert_policy.billing_reconcile_drift_warning.conditions[0].condition_threshold[0].comparison == "COMPARISON_GT" &&
      google_monitoring_alert_policy.billing_reconcile_drift_warning.conditions[0].condition_threshold[0].threshold_value == 0 &&
      google_monitoring_alert_policy.billing_reconcile_drift_critical.severity == "CRITICAL" &&
      google_monitoring_alert_policy.billing_reconcile_drift_critical.conditions[0].condition_threshold[0].comparison == "COMPARISON_GT" &&
      google_monitoring_alert_policy.billing_reconcile_drift_critical.conditions[0].condition_threshold[0].threshold_value == 5
    )
    error_message = "Drift: a warning from 1 differing charge (more than 0) and a critical above 5 in the hour."
  }

  assert {
    condition = (
      strcontains(google_logging_metric.billing_reconcile_drift.filter, "billing_reconcile_drift\"") &&
      strcontains(google_logging_metric.billing_reconcile_drift.filter, "billing_reconcile_drift_unapplied")
    )
    error_message = "The drift metric must count both the corrected charges and the ones reconcile cannot correct."
  }

  assert {
    # The same sync service serves the hourly at-risk pass (a missed webhook applied: the automatic
    # response working) and the manager's return from the hosted payment page (a payment applied
    # before its webhook: normal), so the lines carry their origin and only the daily pass pages.
    condition     = strcontains(google_logging_metric.billing_reconcile_drift.filter, "jsonPayload.origin=\"RECONCILE_FULL\"")
    error_message = "The drift metric must count only the differences the daily FULL pass found (origin RECONCILE_FULL), not the hourly at-risk pass or the on-demand refresh."
  }
}

run "every_metric_an_alert_reads_triggers_the_propagation_wait" {
  # An alert created in the same apply as its metric can 404 for up to ten minutes, and a later
  # change to a metric must re-run the wait: each metric a billing policy reads is a trigger key.
  command = plan

  assert {
    condition = alltrue([
      for key in [
        "billing_webhook_failure_id",
        "billing_webhook_5xx_id",
        "billing_webhook_queue_paused_id",
        "billing_reconcile_success_id",
        "billing_reconcile_truncated_id",
        "billing_reconcile_drift_id",
        "billing_charge_creation_stuck_id",
        "billing_missing_subscription_id",
        "billing_suspension_freeze_id",
        "billing_template_missing_id",
        "billing_dispute_opened_id",
        "billing_job_run_issue_id",
        "billing_job_run_sweep_id",
        "billing_job_run_reminders_id",
        "billing_job_run_reconcile_id",
        "billing_job_run_purge_id",
        "billing_purge_signal_job_failed_id",
        "billing_purge_signal_provider_incomplete_id",
        "billing_purge_signal_payment_during_purge_id",
        "billing_purge_signal_warning_failed_id",
      ] : contains(keys(time_sleep.log_metric_propagation.triggers), key)
    ])
    error_message = "time_sleep.log_metric_propagation.triggers must hold the id of every log-based metric a billing alert policy reads."
  }

  assert {
    condition     = length(time_sleep.log_metric_propagation.triggers) == 3 + 11 + 5 + 4
    error_message = "The trigger set is the 3 earlier metrics plus the 11 billing alert metrics plus one per billing job (5) plus one per purge signal (4): a dashboard-only metric must not be added."
  }
}

run "billing_dashboard_shows_exact_kpi_numbers_and_the_weekly_share" {
  # Widgets are asserted through the local: the policy names inside the incident list are
  # unknown at plan time, so the dashboard JSON is not decodable here. Like every query string in
  # this module, the rendered tiles are validated live by Cloud Monitoring.
  command = plan

  assert {
    condition     = length(local.billing_dashboard_widgets) == 10
    error_message = "Expected 10 tiles: the weekly provider-read share, paid by source, reactivation time, reconcile differences per hour, webhook deliveries, the daily KPI lines, the tenant purge runs, the purge signals, the purge DLQ depth and the alert incident list."
  }

  assert {
    condition = alltrue([
      contains([for w in local.billing_dashboard_widgets : w.title], "Share of charges paid by a provider read, weekly (drift indicator)"),
      contains([for w in local.billing_dashboard_widgets : w.title], "Charges paid, by source (WEBHOOK vs PROVIDER_READ)"),
      contains([for w in local.billing_dashboard_widgets : w.title], "Payment to reactivation time, p95 (ms)"),
      contains([for w in local.billing_dashboard_widgets : w.title], "Daily billing KPIs (the billing_kpi_daily lines)"),
      contains([for w in local.billing_dashboard_widgets : w.title], "Billing alerts (open incidents)"),
      contains([for w in local.billing_dashboard_widgets : w.title], "Tenant purge runs, per day"),
      contains([for w in local.billing_dashboard_widgets : w.title], "Tenant purge DLQ depth (undelivered messages)"),
      length([for w in local.billing_dashboard_widgets : w if startswith(w.title, "Tenant purge signals, per day")]) == 1,
    ])
    error_message = "The Billing dashboard must carry the tiles the story names and the alert incident list."
  }

  assert {
    condition = (
      length([for w in local.billing_dashboard_widgets : w if can(w.logsPanel)]) == 1 &&
      strcontains([for w in local.billing_dashboard_widgets : w.logsPanel.filter if can(w.logsPanel)][0], "jsonPayload.message=\"billing_kpi_daily\"")
    )
    error_message = "The daily KPI values are shown by a logs panel over the billing_kpi_daily lines: a percentile of a distribution metric would chart a bucket estimate (a zero as a fraction), never the daily value."
  }

  assert {
    condition = (
      strcontains([for w in local.billing_dashboard_widgets : w.xyChart.dataSets[0].timeSeriesQuery.timeSeriesFilterRatio.numerator.filter if can(w.xyChart.dataSets[0].timeSeriesQuery.timeSeriesFilterRatio)][0], "metric.label.source=\"PROVIDER_READ\"") &&
      [for w in local.billing_dashboard_widgets : w.xyChart.dataSets[0].timeSeriesQuery.timeSeriesFilterRatio.numerator.aggregation.alignmentPeriod if can(w.xyChart.dataSets[0].timeSeriesQuery.timeSeriesFilterRatio)][0] == "604800s"
    )
    error_message = "The paid-with-no-manual-action KPI is the weekly PROVIDER_READ share of every billing_charge_paid line, not two daily bars."
  }

  assert {
    # A log-based series carries the Cloud Run revision: a percentile per series is one line per
    # revision on a deploy day, and none of them is the platform-wide p95.
    condition = (
      [for w in local.billing_dashboard_widgets : w.xyChart.dataSets[0].timeSeriesQuery.timeSeriesFilter.aggregation.crossSeriesReducer if w.title == "Payment to reactivation time, p95 (ms)"][0] == "REDUCE_PERCENTILE_95" &&
      [for w in local.billing_dashboard_widgets : w.xyChart.dataSets[0].timeSeriesQuery.timeSeriesFilter.aggregation.perSeriesAligner if w.title == "Payment to reactivation time, p95 (ms)"][0] == "ALIGN_DELTA"
    )
    error_message = "The payment-to-reactivation p95 must combine the distributions across Cloud Run revisions (ALIGN_DELTA then REDUCE_PERCENTILE_95), not align a percentile per revision."
  }
}

run "no_billing_policy_uses_a_comparison_the_live_api_rejects" {
  # infra/terraform/README.md § Gotchas: Cloud Monitoring accepts only COMPARISON_GT and
  # COMPARISON_LT on a threshold condition, while Terraform's schema (and `terraform validate`)
  # lists all six, so a COMPARISON_GE passes every offline check and fails the apply.
  command = plan

  assert {
    condition = alltrue(flatten([
      for policy in concat(
        [
          google_monitoring_alert_policy.billing_webhook_failure,
          google_monitoring_alert_policy.billing_reconcile_failing,
          google_monitoring_alert_policy.billing_reconcile_truncated,
          google_monitoring_alert_policy.billing_reconcile_drift_warning,
          google_monitoring_alert_policy.billing_reconcile_drift_critical,
          google_monitoring_alert_policy.billing_charge_creation_stuck,
          google_monitoring_alert_policy.billing_missing_subscription,
          google_monitoring_alert_policy.billing_suspension_freeze,
          google_monitoring_alert_policy.billing_template_missing,
          google_monitoring_alert_policy.billing_dispute_opened,
        ],
        [for policy in google_monitoring_alert_policy.billing_job_did_not_run : policy],
        [for policy in google_monitoring_alert_policy.billing_purge_signal : policy],
        ) : [
        for condition in policy.conditions : contains(["COMPARISON_GT", "COMPARISON_LT"], condition.condition_threshold[0].comparison)
      ]
    ]))
    error_message = "Every billing alert condition must use COMPARISON_GT or COMPARISON_LT: the live Cloud Monitoring API rejects the other operators at apply time."
  }
}

run "dashboard_incident_list_names_policies_in_the_short_form_the_api_takes" {
  command = plan

  # A policy's `name` is unknown at plan, so each resource gets the shape the real provider returns:
  # `projects/{project}/alertPolicies/{id}`. A random mock string would hide the bug.

  override_resource {
    target          = google_monitoring_alert_policy.billing_webhook_failure
    override_during = plan
    values = {
      name = "projects/ikaro-test/alertPolicies/1"
    }
  }

  override_resource {
    target          = google_monitoring_alert_policy.billing_reconcile_failing
    override_during = plan
    values = {
      name = "projects/ikaro-test/alertPolicies/2"
    }
  }

  override_resource {
    target          = google_monitoring_alert_policy.billing_reconcile_truncated
    override_during = plan
    values = {
      name = "projects/ikaro-test/alertPolicies/3"
    }
  }

  override_resource {
    target          = google_monitoring_alert_policy.billing_reconcile_drift_warning
    override_during = plan
    values = {
      name = "projects/ikaro-test/alertPolicies/4"
    }
  }

  override_resource {
    target          = google_monitoring_alert_policy.billing_reconcile_drift_critical
    override_during = plan
    values = {
      name = "projects/ikaro-test/alertPolicies/5"
    }
  }

  override_resource {
    target          = google_monitoring_alert_policy.billing_charge_creation_stuck
    override_during = plan
    values = {
      name = "projects/ikaro-test/alertPolicies/6"
    }
  }

  override_resource {
    target          = google_monitoring_alert_policy.billing_missing_subscription
    override_during = plan
    values = {
      name = "projects/ikaro-test/alertPolicies/7"
    }
  }

  override_resource {
    target          = google_monitoring_alert_policy.billing_suspension_freeze
    override_during = plan
    values = {
      name = "projects/ikaro-test/alertPolicies/8"
    }
  }

  override_resource {
    target          = google_monitoring_alert_policy.billing_template_missing
    override_during = plan
    values = {
      name = "projects/ikaro-test/alertPolicies/9"
    }
  }

  override_resource {
    target          = google_monitoring_alert_policy.billing_dispute_opened
    override_during = plan
    values = {
      name = "projects/ikaro-test/alertPolicies/10"
    }
  }

  override_resource {
    target          = google_monitoring_alert_policy.billing_job_did_not_run
    override_during = plan
    values = {
      name = "projects/ikaro-test/alertPolicies/11"
    }
  }

  override_resource {
    target          = google_monitoring_alert_policy.billing_purge_signal
    override_during = plan
    values = {
      name = "projects/ikaro-test/alertPolicies/12"
    }
  }

  assert {
    # The first staging apply failed with `Field gridLayout.widget[6].incidentList.policyNames has an
    # invalid value of "projects/ikaro-staging/alertPolicies/<id>": name must have the format
    # alertPolicies/{id}` (M26-S36). Every one of the 19 policies is listed, none with its project.
    condition = (
      length([for w in local.billing_dashboard_widgets : w if can(w.incidentList)]) == 1 &&
      length([for w in local.billing_dashboard_widgets : w.incidentList.policyNames if can(w.incidentList)][0]) == 19 &&
      alltrue([for name in [for w in local.billing_dashboard_widgets : w.incidentList.policyNames if can(w.incidentList)][0] : startswith(name, "alertPolicies/")])
    )
    error_message = "The dashboard incident list must name all 19 billing alert policies as alertPolicies/{id}: the Cloud Monitoring dashboard API rejects the full projects/{project}/alertPolicies/{id} form."
  }
}

run "purge_signal_metrics_read_the_field_that_is_each_lines_contract" {
  # Each filter matches the line as it is logged (M27-S23): `message` when the message is the bare
  # name, `event` when a sentence follows the message, and the message prefix for the one line that
  # has neither. A renamed line silently stops alerting, so each string is pinned.
  command = plan

  assert {
    condition = (
      strcontains(google_logging_metric.billing_purge_signal["job_failed"].filter, "jsonPayload.message=\"billing_purge_job_failed\"") &&
      strcontains(google_logging_metric.billing_purge_signal["provider_incomplete"].filter, "jsonPayload.event=\"billing_purge_provider_incomplete\"") &&
      strcontains(google_logging_metric.billing_purge_signal["payment_during_purge"].filter, "jsonPayload.message:\"billing_payment_during_purge\"") &&
      strcontains(google_logging_metric.billing_purge_signal["warning_failed"].filter, "jsonPayload.event=\"notification_purge_warning_failed\"")
    )
    error_message = "Each purge-signal metric must filter on its line's contract field: message for billing_purge_job_failed, event for billing_purge_provider_incomplete and notification_purge_warning_failed, the message prefix for billing_payment_during_purge."
  }

  assert {
    condition = alltrue([
      for metric in google_logging_metric.billing_purge_signal : (
        metric.metric_descriptor[0].metric_kind == "DELTA" && metric.metric_descriptor[0].value_type == "INT64"
      )
    ])
    error_message = "Every purge-signal metric must be a DELTA INT64 counter."
  }
}

run "purge_signal_policies_page_on_any_line_and_only_the_warning_failure_is_a_warning" {
  # One line is one incident: a count above zero over an hour. The seven-day warning e-mail is
  # retried by Pub/Sub and does not hold the purge, so its policy is a WARNING; the others page.
  command = plan

  assert {
    condition = alltrue([
      for policy in google_monitoring_alert_policy.billing_purge_signal : (
        policy.conditions[0].condition_threshold[0].comparison == "COMPARISON_GT" &&
        policy.conditions[0].condition_threshold[0].threshold_value == 0 &&
        policy.conditions[0].condition_threshold[0].aggregations[0].alignment_period == "3600s"
      )
    ])
    error_message = "Every purge-signal policy must fire on any line (a count above zero) over a 3600 s window."
  }

  assert {
    condition = (
      google_monitoring_alert_policy.billing_purge_signal["warning_failed"].severity == "WARNING" &&
      google_monitoring_alert_policy.billing_purge_signal["job_failed"].severity != "WARNING" &&
      google_monitoring_alert_policy.billing_purge_signal["provider_incomplete"].severity != "WARNING" &&
      google_monitoring_alert_policy.billing_purge_signal["payment_during_purge"].severity != "WARNING"
    )
    error_message = "Only the purge warning e-mail failure is a WARNING; the failed job, the incomplete provider step and a payment during a purge page."
  }
}

run "purge_dead_letters_page_through_the_shared_dlq_alert_with_a_no_replay_runbook_pointer" {
  # The shared DLQ policy already matches every ikaro-TenantPurge*-dlq-inspect subscription, so a
  # purge dead letter needs no policy of its own (M27-S23); its documentation tells the operator not
  # to replay it and names the purge runbook, and the dashboard tile reads the same subscriptions.
  command = plan

  assert {
    condition = (
      strcontains(google_monitoring_alert_policy.dlq_undelivered.documentation[0].content, "${var.runbook_base_url}#purge-job-failed-or-stalled") &&
      strcontains(google_monitoring_alert_policy.dlq_undelivered.documentation[0].content, "do NOT replay") &&
      strcontains(google_monitoring_alert_policy.dlq_undelivered.documentation[0].content, "TenantPurgeWarning-*` dead letter is the seven-day warning e-mail")
    )
    error_message = "The shared DLQ alert's documentation must link the purge runbook and say a purge dead letter is not replayed."
  }

  assert {
    condition = (
      length([for w in local.billing_dashboard_widgets : w if w.title == "Tenant purge DLQ depth (undelivered messages)"]) == 1 &&
      strcontains([for w in local.billing_dashboard_widgets : w.xyChart.dataSets[0].timeSeriesQuery.timeSeriesFilter.filter if w.title == "Tenant purge DLQ depth (undelivered messages)"][0], "TenantPurge.*")
    )
    error_message = "The purge DLQ tile must read the subscriptions of the purge topics (ikaro-TenantPurge*-dlq-inspect)."
  }

  assert {
    condition     = can(regex("^${local.billing_purge_dlq_pattern}$", "ikaro-TenantPurgeRequested-purge-tenant-billing-dlq-inspect")) && can(regex("^${local.billing_purge_dlq_pattern}$", "ikaro-cron-billing-tenant-purge-billing-tenant-purge-dlq-inspect")) && can(regex("^${local.billing_purge_dlq_pattern}$", "ikaro-TenantPurgeWarning-send-tenant-purge-warning-notification-dlq-inspect"))
    error_message = "The purge DLQ pattern must match the real subscription names modules/pubsub builds (ikaro-<topic>-<consumer>-dlq-inspect) for the purge topics."
  }
}
