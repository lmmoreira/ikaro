# Terraform foundation control plane

This directory is the separately protected Terraform boundary for TD34. It
owns project IAM, service-account IAM, resource IAM, enabled APIs, custom roles,
Terraform control identities and the relay VM. Normal `infra/terraform/envs/*`
roots must not manage those security-boundary resources.

Three things to know before changing a file here:

- A merged change applies nothing until someone dispatches `foundation-deploy.yml` with `apply=true` from `main` (§ Permanent foundation workflow).
- Any commit that touches this directory, this README included, blocks the next `envs/*` apply until such a Foundation apply has succeeded in both environments (§ Verifying Foundation state).
- A change to `infra/terraform/pubsub-catalog.json` alone changes what these roots grant and also needs an apply, though nothing checks it.

## State and identities

Each foundation root has a separate state prefix in `gs://ikaro-tfstate`:

| Environment | Prefix | Foundation deployer | GitHub Environment |
|---|---|---|---|
| staging | `foundation/staging` | `ikaro-tf-foundation@ikaro-staging` | `staging-foundation` |
| prod | `foundation/prod` | `ikaro-tf-foundation@ikaro-prod` | `production-foundation` |

## Relay database provisioning order (TD32)

The relay VM is on-demand, but its Cloud SQL identity is persistent whenever a
database instance is configured. In `foundation/envs/prod/terraform.tfvars`, keep
`create_relay_vm = false` unless an operator session is explicitly required.
After the production Cloud SQL instance is created, add its non-secret
`relay_db_instance_name` and `relay_db_instance_connection_name` values to the
same file (their variables default to empty) and apply Foundation first. The application migration that grants
the relay read-only schema privileges must run only after that Foundation apply
has created `google_sql_user.relay`; otherwise the migration intentionally has
no relay role to grant and its recorded run cannot be replayed automatically.

Staging has known instance values in its Foundation variable defaults. Production
does not have an instance until the database is provisioned, so its empty
defaults are deliberate and must be replaced through a reviewed change when
the database becomes available.

The foundation deployer is keyless. Google permits WIF impersonation only for
`lmmoreira/ikaro` on `refs/heads/main` with the matching protected GitHub
Environment claim. The planner (`ikaro-tf-foundation-planner@`) is
repository-scoped and read-only so a PR can plan.

### Phase-3 enablement

*History of the first enablement. The current role sets are `foundation_deployer_project_roles` and `foundation_planner_project_roles` in `modules/control-plane/main.tf`, plus the custom-role grants in `envs/*/main.tf` (resource-IAM writer and relay VM operator for the deployer, relay VM reader for the planner). Today the deployer also holds `roles/iam.roleAdmin`, and the planner also `roles/iam.roleViewer`.*

Before moving any existing IAM/API resource, the control plane grants the
protected foundation deployer only project-IAM, service-account-IAM, and
Service Usage administration. It deliberately excludes `roles/owner` and
resource-specific administrator roles; those are added only with the reviewed
ownership-transfer slice that needs them. The foundation planner receives only
the existing IAM-policy reader custom role, service-account viewer, and Service
Usage viewer access. Those roles are sufficient to refresh IAM bindings,
foundation identities, and enabled APIs without mutation.

## One-time bootstrap

**Historical: already done, and the `bootstrap=true` input no longer exists.** `foundation-deploy.yml`'s only input is `apply`. The rest of this section records how it was done; the GitHub Environment settings and the `TF_FOUNDATION_SA_*` secrets it names are still in use.

`foundation-deploy.yml` has a manual `bootstrap=true` dispatch that runs only
from `main`. It first produces a sanitized staging plan, then waits at the
protected `staging-foundation` Environment before re-planning and applying.
Production follows the same plan-then-apply sequence using the existing
`production-infrastructure` Environment, because its current deployer WIF
binding is deliberately restricted to that bootstrap identity. The workflow
uses the existing protected normal deployer exactly once to create the
foundation identities, their WIF bindings, and state-prefix access. It then
proves that the new foundation identity can be impersonated through the
independently protected foundation GitHub Environment. Plan summaries contain
only resource addresses and actions; saved plan artifacts are deleted and
never uploaded.

Before dispatching bootstrap, configure `staging-foundation` and
`production-foundation` with `main`-only branch policy, required review, and
no administrator bypass. Store `TF_FOUNDATION_SA_STAGING` and
`TF_FOUNDATION_SA_PROD` as environment secrets. These values are service
account identifiers, not bearer credentials; environment scope prevents a
normal workflow from accidentally using the foundation target.

The bootstrap workflow is temporary. TD34's de-privilege phase must remove it
after foundation applies own the complete IAM/API surface and the normal
deployer has lost the permissions needed to create or configure foundation
identities. Do not use `gcloud` or local `terraform apply` for bootstrap or
ongoing foundation changes.

## Permanent foundation workflow

After phase-3 enablement, internal pull requests produce separate, sanitized
staging and production plans using the repository-scoped read-only foundation
planner. A manual `apply=true` dispatch from `main` produces those plans first,
then applies staging and production serially through their matching protected
foundation Environments using only the foundation deployer. Planner account
emails are public identifiers, not credentials; no protected environment is
requested by a pull-request plan. **A merged Foundation pull request applies nothing** — the apply jobs run only on the manual `apply=true` dispatch, so a Foundation change (or a catalog-derived grant for a new Pub/Sub topic) is not live until someone dispatches it. See `../README.md`'s new-topic playbook row and its Gotchas.

### Verifying Foundation state from the normal pipeline

`infra-deploy.yml` (the normal `envs/*` pipeline) runs a `foundation-applied-check`
job before `apply-staging`/`apply-prod`, confirming a qualifying Foundation apply
already ran at or after the last commit that touched `foundation/**`. It answers
this purely via `git log`/`git merge-base --is-ancestor` plus the GitHub Actions
API (`gh api .../actions/workflows/foundation-deploy.yml/runs`, default
`GITHUB_TOKEN`, `permissions: { actions: read }` only) — it never authenticates
as any GCP identity, foundation or otherwise, and never gains a live Terraform
credential. This deliberately keeps the check itself on the zero-new-trust side
of the boundary this document exists to protect: the normal pipeline learns
*whether* Foundation ran, never anything that would let it act as Foundation.
Added M19-S02, 2026-08-11, after a secret's IAM grant was merged into an
orphaned pre-TD34 module (`infra/terraform/modules/iam/`) instead of this
directory's `modules/runtime-identities/`, and shipped to staging with no CI
signal that the real Foundation-owned grant was missing.

### Shared-state bucket policy reads

`ikaro-tfstate` belongs to the production project, while both foundation states
manage condition-scoped IAM bindings on that bucket. Terraform refreshes every
`google_storage_bucket_iam_member` through `storage.buckets.getIamPolicy`,
which is distinct from object access to a state prefix. The production
foundation state therefore grants the existing read-only IAM-policy-reader
custom role to both foundation deployers and the staging foundation planner.
That cross-project read binding was installed during the TD34 migration and is
now managed by the foundation layers.

### Historical state-prefix bridge

During the TD34 migration, a temporary state-prefix bridge granted the legacy
deployers access to initialize the empty `foundation/<env>/` prefixes and
install the permanent foundation bindings. The bridge and its migration-only
Terraform module have now been removed; the foundation identities own these
prefixes directly.

## Migration order

*Historical: the TD34 migration is complete. The live negative-permission check is `infra-deploy.yml`'s `verify-normal-deployer-*` dispatch (`../README.md` § Pipeline triggers); there is no scheduled drift check for Foundation itself.*

1. Bootstrap this control plane and verify foundation WIF.
2. Adopt IAM/API resources into foundation state without recreating bindings.
3. Remove their ownership from normal environment roots.
4. Revoke the normal deployer's broad IAM and service-account capabilities.
5. Add and run live negative-permission and drift checks.
