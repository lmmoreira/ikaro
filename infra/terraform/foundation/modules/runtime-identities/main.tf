locals {
  service_accounts = {
    backend        = "Ikaro backend runtime SA (${var.environment})"
    bff            = "Ikaro BFF runtime SA (${var.environment})"
    web            = "Ikaro web runtime SA (${var.environment})"
    pubsub_invoker = "Pub/Sub push OIDC identity (${var.environment})"
    migrate        = "Ikaro migration Cloud Run Job SA (${var.environment})"
  }

  project_roles = {
    backend_cloudsql_client          = { role = "roles/cloudsql.client", principal = "backend" }
    migrate_cloudsql_client          = { role = "roles/cloudsql.client", principal = "migrate" }
    backend_cloudtrace_agent         = { role = "roles/cloudtrace.agent", principal = "backend" }
    backend_monitoring_metric_writer = { role = "roles/monitoring.metricWriter", principal = "backend" }
    bff_cloudtrace_agent             = { role = "roles/cloudtrace.agent", principal = "bff" }
    bff_monitoring_metric_writer     = { role = "roles/monitoring.metricWriter", principal = "bff" }
  }

  secret_accessors_base = {
    # openrouter-api-key/anthropic-api-key/openai-api-key (M19-S02): granted now since the
    # secret containers and this SA both already exist — harmless ahead of S03's Anthropic/OpenAI
    # adapters landing, same reasoning as cloudflare-api-token below being granted ahead of S40.
    # openrouter-management-api-key (M19-S08 follow-up): the container landed in PR #370 (envs/*
    # only, per TD39 — this grant couldn't be in that same PR); granting it here unblocks the
    # Cloud Run revision update PR #370's own apply left failing on Permission denied.
    # asaas-api-key (M26-S01): the backend's outbound Asaas API key. asaas-webhook-token (bff
    # below): the inbound webhook token only the BFF verifies. PR1 created both containers and
    # wired secret_env_vars in envs/*; until this grant is applied and a version is populated, the
    # next envs/* revision for that service fails resolving secret_key_ref.
    # stripe-secret-key (M28-S03): the backend's outbound Stripe API key. stripe-webhook-secret
    # (bff below): the webhook endpoint's signing secret, which only the BFF verifies. The
    # containers were created in envs/* first; this Foundation-only change grants the accessors.
    # Neither secret has a value or a secret_env_vars mount yet, so no revision resolves them
    # until the populate step and the wiring change; the grant must be applied before that wiring.
    # turnstile-secret-key (M20-S14): Turnstile's siteverify call moved from the BFF to the
    # backend — the BFF's ALL_TRAFFIC egress has no Cloud NAT, so its outbound call to Cloudflare
    # had no route out; the backend's PRIVATE_RANGES_ONLY egress already bypasses the VPC for
    # public destinations, same as its existing OpenRouter calls. PR1 granted this ahead of PR2's
    # app-code+envs/* change; PR2 is now confirmed live (a real staging submission was verified
    # end-to-end against Cloudflare's real siteverify endpoint, 2026-08-28) — this PR (3 of 3)
    # removes the now-unused grant from `bff` below.
    backend = ["db-password", "jwt-secret", "internal-api-key", "platform-admin-key", "hotsite-revalidate-secret", "brevo-smtp-key", "openrouter-api-key", "anthropic-api-key", "openai-api-key", "openrouter-management-api-key", "turnstile-secret-key", "asaas-api-key", "stripe-secret-key"]
    # TD38: web-internal-key is the shared secret checked by WebOnlyGuard (bff reads it to
    # verify) and sent by web on every BFF call (web reads it to send) — both sides need it.
    bff     = ["jwt-secret", "internal-api-key", "google-oauth-client-id", "google-oauth-client-secret", "web-internal-key", "asaas-webhook-token", "stripe-webhook-secret"]
    web     = ["jwt-secret", "hotsite-revalidate-secret", "web-internal-key"]
    migrate = ["db-migrator-password"]
  }

  secret_accessors = var.environment == "prod" ? merge(local.secret_accessors_base, { backend = concat(local.secret_accessors_base.backend, ["cloudflare-api-token"]) }) : local.secret_accessors_base
  secret_bindings  = merge([for principal, secrets in local.secret_accessors : { for secret in secrets : "${principal}-${secret}" => { principal = principal, secret = secret } }]...)
}

resource "google_service_account" "runtime" {
  for_each = local.service_accounts

  account_id   = "ikaro-${replace(each.key, "_", "-")}"
  display_name = each.value
  project      = var.project_id
}

resource "google_project_iam_member" "runtime" {
  for_each = local.project_roles

  project = var.project_id
  role    = each.value.role
  member  = "serviceAccount:${google_service_account.runtime[each.value.principal].email}"
}

resource "google_service_account_iam_member" "backend_token_creator_self" {
  service_account_id = google_service_account.runtime["backend"].name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = "serviceAccount:${google_service_account.runtime["backend"].email}"
}

# Normal Terraform still attaches these identities to the Cloud Run services,
# migration Job, and Pub/Sub push subscriptions it owns. Keep actAs scoped to
# these runtime identities; it must never apply to a Foundation identity.
resource "google_service_account_iam_member" "normal_deployer_runtime_service_account_user" {
  for_each = google_service_account.runtime

  service_account_id = each.value.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:ikaro-tf-deployer@${var.project_id}.iam.gserviceaccount.com"
}

resource "google_storage_bucket_iam_member" "backend_object_admin" {
  for_each = { uploads = var.uploads_bucket_name, public = var.public_bucket_name }

  bucket = each.value
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${google_service_account.runtime["backend"].email}"
}

resource "google_secret_manager_secret_iam_member" "accessor" {
  for_each = local.secret_bindings

  secret_id = var.secret_ids[each.value.secret]
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.runtime[each.value.principal].email}"
}
