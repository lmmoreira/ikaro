# Guards the live secret catalog (M17-S16, extended by M17-S20, TD38, M19-S02, M19-S08, and
# M20-S05, M26-S01 and M28-S03): the 19 always-on containers, the prod-only cloudflare-api-token, automatic
# replication, and labels wiring — no values, no IAM (that's S17).

mock_provider "google" {}

variables {
  project_id  = "ikaro-test"
  environment = "staging"
  labels      = { env = "staging", managed-by = "terraform" }
}

run "staging_provisions_the_nineteen_base_secrets_only" {
  command = plan

  assert {
    condition = sort(keys(google_secret_manager_secret.this)) == sort([
      "db-password",
      "db-migrator-password",
      "jwt-secret",
      "internal-api-key",
      "platform-admin-key",
      "hotsite-revalidate-secret",
      "google-oauth-client-id",
      "google-oauth-client-secret",
      "brevo-smtp-key",
      "web-internal-key",
      "openrouter-api-key",
      "anthropic-api-key",
      "openai-api-key",
      "openrouter-management-api-key",
      "turnstile-secret-key",
      "asaas-api-key",
      "asaas-webhook-token",
      "stripe-secret-key",
      "stripe-webhook-secret",
    ])
    error_message = "Staging must provision exactly the 19 base secrets — no cloudflare-api-token."
  }
}

run "prod_also_provisions_cloudflare_api_token" {
  command = plan

  variables {
    environment = "prod"
  }

  assert {
    condition     = contains(keys(google_secret_manager_secret.this), "cloudflare-api-token")
    error_message = "Prod must additionally provision cloudflare-api-token (edge module consumer)."
  }

  assert {
    condition     = contains(keys(google_secret_manager_secret.this), "web-internal-key")
    error_message = "Prod must also provision web-internal-key (TD38, shared web<->bff secret)."
  }

  assert {
    condition     = length(google_secret_manager_secret.this) == 20
    error_message = "Prod must provision exactly 20 secrets (19 base + cloudflare-api-token)."
  }
}

run "every_secret_uses_automatic_replication" {
  command = plan

  assert {
    condition = alltrue([
      for s in google_secret_manager_secret.this : length(s.replication[0].auto) == 1
    ])
    error_message = "Every secret must use automatic (multi-region) replication — no user_managed region pinning."
  }
}

run "every_secret_carries_the_common_labels" {
  command = plan

  assert {
    condition = alltrue([
      for s in google_secret_manager_secret.this : s.labels == var.labels
    ])
    error_message = "Every secret must carry var.labels."
  }
}

