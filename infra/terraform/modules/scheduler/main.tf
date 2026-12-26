# modules/scheduler — Cloud Scheduler cron jobs publishing to the cron
# Pub/Sub topics (S19). Implemented in M17-S21.
#
# Hand-authored, not scanner-derived: unlike modules/pubsub's topics/subs
# (which come from the code's own subscribe()/registerTrigger() call sites),
# Scheduler jobs — cadence + which topic to hit — aren't discoverable by
# scanning the backend. Adding a new cron trigger in code means adding its
# job here by hand too (not a fixed count — see locals.jobs below for the
# current list; a stale hardcoded count here has drifted before, Codex
# review finding, PR #422).
#
# Pub/Sub-target jobs have no service-account field (HTTP targets only) —
# the publish is performed by the built-in Cloud Scheduler service agent,
# granted pubsub.publisher on each cron topic below. No custom Scheduler SA.
locals {
  # Loyalty's two concerns keep their pre-existing, independent cadences
  # (pre-M17 docs) — merging them onto one schedule would silently regress
  # actual point expiry from daily to weekly (an already-expired entry
  # staying visible/spendable in a customer's balance for up to 6 extra
  # days). See M17-S03's job-pattern unification for the two independent
  # trigger handlers this fans out to.
  jobs = {
    ikaro-cron-reminders = {
      topic_key = "cron-reminders"
      schedule  = "*/30 * * * *"
    }
    ikaro-cron-loyalty-expiry = {
      topic_key = "cron-loyalty-expiry"
      schedule  = "0 2 * * *"
    }
    ikaro-cron-loyalty-expiry-warning = {
      topic_key = "cron-loyalty-expiry-warning"
      schedule  = "0 6 * * 1"
    }
    ikaro-cron-outbox-relay = {
      topic_key = "cron-outbox-relay"
      schedule  = var.outbox_relay_schedule
    }
    ikaro-cron-chatbot-retention-purge = {
      topic_key = "cron-chatbot-retention-purge"
      schedule  = "0 3 * * *"
    }
    ikaro-cron-chatbot-balance-poll = {
      topic_key = "cron-chatbot-balance-poll"
      schedule  = "*/15 * * * *"
    }
    ikaro-cron-lead-form-retention = {
      topic_key = "cron-lead-form-retention"
      schedule  = "0 3 * * *"
    }
    ikaro-cron-resource-occupancy-retention-purge = {
      topic_key = "cron-resource-occupancy-retention-purge"
      schedule  = "0 3 * * *"
    }
    ikaro-cron-billing-issue-charges = {
      topic_key = "cron-billing-issue-charges"
      schedule  = "30 4 * * *"
    }
    ikaro-cron-billing-status-sweep = {
      topic_key = "cron-billing-status-sweep"
      schedule  = "40 * * * *"
    }
    ikaro-cron-billing-reconcile = {
      topic_key = "cron-billing-reconcile"
      schedule  = "10 * * * *"
    }
    ikaro-cron-billing-self-heal = {
      topic_key = "cron-billing-self-heal"
      schedule  = "25 * * * *"
    }
    ikaro-cron-billing-reminders = {
      topic_key = "cron-billing-reminders"
      schedule  = "0 11 * * *"
    }
    ikaro-cron-billing-provider-events-purge = {
      topic_key = "cron-billing-provider-events-purge"
      schedule  = "30 5 * * *"
    }
    # The daily purge sweep (UC-132, M27-S23): 01:00 in Sao Paulo (UTC-3 all year), before issue-charges
    # (04:30), the provider-events purge (05:30) and the dunning reminders (11:00), so a purge requested
    # today is visible to every later job the same day. Created paused in both environments until its
    # activation stories (S25b for staging, M26-S39 for production).
    ikaro-cron-billing-tenant-purge = {
      topic_key = "cron-billing-tenant-purge"
      schedule  = "0 4 * * *"
    }
  }
}

resource "google_cloud_scheduler_job" "cron" {
  for_each = local.jobs

  project     = var.project_id
  region      = var.region
  name        = each.key
  description = "Ikaro cron tick — publishes to Pub/Sub topic ${each.value.topic_key}."
  schedule    = each.value.schedule
  time_zone   = "UTC"
  # Jobs listed in var.paused_job_keys are created but never fire (e.g. billing
  # jobs in prod until collection launches).
  paused = contains(var.paused_job_keys, each.key)

  pubsub_target {
    topic_name = var.cron_topic_ids[each.value.topic_key]
    # Empty JSON payload — the tick itself carries no business fact, only
    # "run now" (M17-S03: cron ticks travel on a dedicated ITriggerBus
    # channel, not as a DomainEvent, precisely because they have no real
    # tenantId).
    data = base64encode("{}")
  }

  retry_config {
    retry_count = 3
  }
}
